"use client"

import { useChat } from "@ai-sdk/react"
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai"
import { ArrowDownIcon } from "lucide-react"
import Image from "next/image"
import { useEffect, useRef, useState } from "react"

import { GEMINI_MODEL, type GatewayModel } from "@/lib/models"
import { outstandingIssues } from "@/lib/discovery-context"
import { detectDiscoveryProfile } from "@/lib/domain-profiles"
import { buildCanonicalProjectBrief } from "@/lib/project-brief"
import {
  replayProjectSession,
  type LocalProjectDecision,
} from "@/lib/project-state"
import { type ChatUIMessage } from "@/tools"
import { ChatMessage } from "@/components/chat-message"
import { ProjectEntry } from "@/components/project-entry"
import { ProjectReview } from "@/components/project-review"
import { ProjectSummary } from "@/components/project-summary"
import { PromptForm } from "@/components/prompt-form"
import { QuestionCard } from "@/components/question-card"
import { SiteHeader } from "@/components/site-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"

const conversationColumn = "mx-auto w-full max-w-2xl px-4 sm:px-6"

export function Chat({ models }: { models: GatewayModel[] }) {
  const [review, setReview] = useState<"unstarted" | "open" | "closed">(
    "unstarted"
  )
  const reviewTrigger = useRef<HTMLButtonElement>(null)
  const [projectDecisions, setProjectDecisions] = useState<
    LocalProjectDecision[]
  >([])
  const [briefDraft, setBriefDraft] = useState<{
    key: string
    markdown: string
    fallback: boolean
  } | null>(null)
  const [isGeneratingBrief, setIsGeneratingBrief] = useState(false)
  const briefRequest = useRef<{
    id: number
    controller: AbortController
  } | null>(null)
  const lastExtractedTranscript = useRef<string | null>(null)
  const {
    messages,
    sendMessage,
    regenerate,
    status,
    stop,
    error,
    setMessages,
    addToolOutput,
  } = useChat<ChatUIMessage>({
    sendAutomaticallyWhen: ({ messages }) => {
      const last = messages.at(-1)
      if (last?.role !== "assistant") return false

      // Server tool results already continue on the server.
      const stepStart = last.parts.findLastIndex(
        (part) => part.type === "step-start"
      )
      return (
        last.parts
          .slice(stepStart + 1)
          .some(
            (part) =>
              part.type === "tool-ask_user" && part.state === "output-available"
          ) && lastAssistantMessageIsCompleteWithToolCalls({ messages })
      )
    },
  })

  useEffect(() => {
    return () => {
      briefRequest.current?.controller.abort()
    }
  }, [messages, projectDecisions])

  const requestOptions = { body: { model: models[0]?.id, projectDecisions } }

  function submitMessage(text: string) {
    return sendMessage({ text }, requestOptions)
  }

  if (messages.length === 0) {
    return <ProjectEntry onSubmit={submitMessage} />
  }

  const session = replayProjectSession(messages, projectDecisions)
  const fields = [...session.fields.values()]
  const outstanding = outstandingIssues(session)
  const isBusy = status === "submitted" || status === "streaming"
  const isReviewOpen = review === "open"

  function decide(key: string, value?: string) {
    const itemId = session.decisionItemIds.get(key)
    if (isBusy || !itemId || !session.lastToolOperationId) return
    const envelope = {
      version: 1 as const,
      projectId: session.state.projectId,
      baseRevision: session.state.revision,
      id: `decision:${crypto.randomUUID()}`,
      itemId,
    }
    const next: LocalProjectDecision[] = [
      ...projectDecisions,
      {
        afterOperationId: session.lastToolOperationId,
        operation:
          value === undefined
            ? { ...envelope, type: "confirm" }
            : {
                ...envelope,
                type: "correct",
                value,
                evidence: [],
                evidenceIds: [],
              },
      },
    ]
    if (!replayProjectSession(messages, next).validDecisions) return
    setProjectDecisions(next)
  }

  function reopenIssue(issueId: string) {
    if (isBusy || !session.lastToolOperationId) return
    const next: LocalProjectDecision[] = [
      ...projectDecisions,
      {
        afterOperationId: session.lastToolOperationId,
        operation: {
          version: 1,
          projectId: session.state.projectId,
          baseRevision: session.state.revision,
          id: `decision:${crypto.randomUUID()}`,
          type: "set-issue-status",
          status: "open",
          issueId,
        },
      },
    ]
    if (!replayProjectSession(messages, next).validDecisions) return
    setProjectDecisions(next)
    void sendMessage(undefined, {
      body: { ...requestOptions.body, projectDecisions: next },
    })
  }

  const lastExtractionIndex = messages.findLastIndex(({ parts }) =>
    parts.some(
      (part) =>
        part.type === "tool-update_project_state" &&
        part.state === "output-available" &&
        "kind" in part.input &&
        part.input.kind === "transcript_extraction" &&
        "accepted" in part.output &&
        part.output.accepted
    )
  )
  const recentAnswers = messages
    .slice(lastExtractionIndex + 1)
    .filter(({ role }) => role === "user")
    .map(({ id, parts }) => ({
      id,
      text: parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("")
        .trim(),
    }))
    .filter(({ text }) => text)
    .slice(-3)
    .reverse()

  const summaryProps = {
    recentAnswers,
    fields: fields.filter(({ key }) => !key.startsWith("issue:")),
    issues: session.state.issues.filter(
      ({ status }) => status !== "invalidated"
    ),
    outstandingCount: outstanding.length,
    onReopen: reopenIssue,
    decisionItemIds: session.decisionItemIds,
    disabled: isBusy,
    onDecision: decide,
  }

  const description =
    messages
      .find(({ role }) => role === "user")
      ?.parts.flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("") ?? ""

  const lastMessage = messages.at(-1)
  const pendingQuestion =
    !isBusy && !error && lastMessage?.role === "assistant"
      ? lastMessage.parts
          .slice(
            lastMessage.parts.findLastIndex(
              (part) => part.type === "step-start"
            ) + 1
          )
          .findLast(
            (part): part is Extract<typeof part, { type: "tool-ask_user" }> =>
              part.type === "tool-ask_user" && part.state === "input-available"
          )
      : undefined

  const pendingInput =
    pendingQuestion?.state === "input-available" ? pendingQuestion.input : null
  const pendingIssueId =
    pendingInput && "issueId" in pendingInput ? pendingInput.issueId : undefined
  const pendingQuestions =
    pendingInput &&
    !session.state.issues.some(
      ({ id, status }) => id === pendingIssueId && status !== "invalidated"
    )
      ? pendingInput.questions.map(({ question }) => question)
      : undefined

  const transcriptKey = JSON.stringify(session.sources)

  const deterministicBrief = buildCanonicalProjectBrief({
    state: session.state,
    profile: detectDiscoveryProfile(description),
    description,
    pendingQuestions,
  })
  const briefSourceKey = JSON.stringify([transcriptKey, deterministicBrief])

  async function generateBriefDraft(
    fallbackMarkdown: string,
    trigger: "open_review" | "regenerate"
  ) {
    briefRequest.current?.controller.abort()
    const requestId = (briefRequest.current?.id ?? 0) + 1
    const controller = new AbortController()
    briefRequest.current = { id: requestId, controller }
    setIsGeneratingBrief(true)

    try {
      const response = await fetch("/api/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: GEMINI_MODEL.id,
          messages,
          projectDecisions,
          pendingQuestions,
          trigger,
        }),
        signal: controller.signal,
      })

      let markdown = fallbackMarkdown
      let fallback = true
      let extractionPart: Extract<
        ChatUIMessage["parts"][number],
        { type: "tool-update_project_state"; state: "output-available" }
      > | null = null
      if (response.ok) {
        const data = (await response.json()) as {
          markdown?: unknown
          fallback?: unknown
          extraction?: {
            toolCallId?: unknown
            input?: unknown
            output?: unknown
          } | null
        }
        if (typeof data.markdown === "string" && data.markdown.trim()) {
          markdown = data.markdown
          fallback = Boolean(data.fallback)
        }
        if (
          data.extraction &&
          typeof data.extraction.toolCallId === "string" &&
          data.extraction.input &&
          data.extraction.output
        ) {
          extractionPart = {
            type: "tool-update_project_state",
            toolCallId: data.extraction.toolCallId,
            state: "output-available",
            input: data.extraction.input as Extract<
              ChatUIMessage["parts"][number],
              { type: "tool-update_project_state"; state: "output-available" }
            >["input"],
            output: data.extraction.output as Extract<
              ChatUIMessage["parts"][number],
              { type: "tool-update_project_state"; state: "output-available" }
            >["output"],
          }
        }
      }

      // Discard stale generation results if a newer request started or was aborted.
      if (controller.signal.aborted || briefRequest.current?.id !== requestId) {
        return
      }
      if (extractionPart) {
        lastExtractedTranscript.current = transcriptKey
        setMessages((previous) => {
          const last = previous.at(-1)
          if (last?.role === "assistant") {
            return [
              ...previous.slice(0, -1),
              { ...last, parts: [...last.parts, extractionPart] },
            ]
          }
          return [
            ...previous,
            {
              id: `extraction-${crypto.randomUUID()}`,
              role: "assistant",
              parts: [extractionPart],
            },
          ]
        })
      }
      setBriefDraft({
        key: extractionPart
          ? JSON.stringify([transcriptKey, markdown])
          : briefSourceKey,
        markdown,
        fallback,
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return
      if (controller.signal.aborted || briefRequest.current?.id !== requestId) {
        return
      }
      setBriefDraft({
        key: briefSourceKey,
        markdown: fallbackMarkdown,
        fallback: true,
      })
    } finally {
      if (briefRequest.current?.id === requestId) {
        setIsGeneratingBrief(false)
      }
    }
  }

  function openReview() {
    if (review === "unstarted") {
      setBriefDraft({
        key: briefSourceKey,
        markdown: deterministicBrief,
        fallback: false,
      })
      setReview("open")
      void generateBriefDraft(deterministicBrief, "open_review")
      return
    }
    setReview("open")
  }

  function retryResponse() {
    if (!lastMessage) return

    const retainedPartIndex = lastMessage.parts.findLastIndex(
      (part) =>
        lastMessage.role === "assistant" &&
        (part.type === "tool-ask_user" ||
          (part.type === "tool-update_project_state" &&
            part.toolCallId === session.lastToolCallId)) &&
        part.state === "output-available"
    )

    // Keep the transcript prefix that supplies evidence and anchors decisions.
    if (retainedPartIndex === -1) return regenerate(requestOptions)

    setMessages([
      ...messages.slice(0, -1),
      {
        ...lastMessage,
        parts: lastMessage.parts.slice(0, retainedPartIndex + 1),
      },
    ])
    return sendMessage(undefined, requestOptions)
  }

  return (
    <>
      <SiteHeader />
      <main
        hidden={isReviewOpen}
        className={
          isReviewOpen
            ? "hidden"
            : "mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:grid-rows-[minmax(0,1fr)] lg:px-4"
        }
      >
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="shrink-0 scrollbar-thin scrollbar-gutter-stable overflow-hidden">
            <div className={`${conversationColumn} pt-4 pb-2`}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-2">
                <h1 className="flex items-center gap-2 text-lg font-bold">
                  <Image
                    src="/images/clarification-questions.webp"
                    alt=""
                    width={24}
                    height={24}
                    className="shrink-0"
                  />
                  בירור והגדרת דרישות
                </h1>
                <Button
                  ref={reviewTrigger}
                  type="button"
                  variant="outline"
                  className="h-11 rounded-lg"
                  onClick={openReview}
                >
                  {review === "unstarted" ? "יצירת טיוטה" : "פתיחת המסמך"}
                </Button>
              </div>
              <ProjectSummary {...summaryProps} variant="mobile" />
            </div>
          </div>
          <MessageScrollerProvider>
            <MessageScroller className="flex-1">
              <MessageScrollerViewport>
                <MessageScrollerContent
                  className={`${conversationColumn} gap-4 py-4`}
                >
                  <div
                    role="log"
                    aria-label="שיחת אפיון הפרויקט"
                    aria-busy={isBusy}
                    className="flex min-w-0 flex-col gap-5"
                  >
                    {messages.map((message, index) => (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor={message.role === "user"}
                      >
                        <ChatMessage
                          message={message}
                          isProjectDescription={index === 0}
                          isStreaming={isBusy && message.id === lastMessage?.id}
                          isCurrent={
                            !pendingQuestion && message.id === lastMessage?.id
                          }
                          onRetry={
                            !isBusy &&
                            !error &&
                            !pendingQuestion &&
                            message.id === lastMessage?.id
                              ? retryResponse
                              : undefined
                          }
                        />
                      </MessageScrollerItem>
                    ))}
                  </div>
                  <p
                    role="status"
                    className={
                      isBusy
                        ? "flex items-center gap-2 text-sm text-muted-foreground"
                        : "sr-only"
                    }
                  >
                    {isBusy && (
                      <>
                        <span
                          aria-hidden="true"
                          className="flex gap-1 text-brand-red-dark"
                        >
                          <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" />
                          <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse motion-safe:[animation-delay:150ms]" />
                          <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse motion-safe:[animation-delay:300ms]" />
                        </span>
                        מכינים את התגובה…
                      </>
                    )}
                  </p>
                  {pendingQuestion && (
                    <QuestionCard
                      part={pendingQuestion}
                      onAnswer={(toolCallId, answer) =>
                        addToolOutput({
                          tool: "ask_user",
                          toolCallId,
                          output: answer,
                          options: requestOptions,
                        })
                      }
                    />
                  )}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton>
                <ArrowDownIcon aria-hidden="true" />
                <span className="sr-only">לסוף השיחה</span>
              </MessageScrollerButton>
            </MessageScroller>
          </MessageScrollerProvider>

          <div className="shrink-0 scrollbar-thin scrollbar-gutter-stable overflow-hidden">
            <div className={`${conversationColumn} space-y-2 pt-1 pb-4`}>
              {error && (
                <div className="flex flex-wrap items-center gap-2">
                  <Alert
                    variant="destructive"
                    className="w-auto flex-1 rounded-lg text-start"
                  >
                    <AlertTitle>לא הצלחנו לקבל תשובה.</AlertTitle>
                    <AlertDescription>
                      התשובות שלכם עדיין מופיעות בשיחה.
                    </AlertDescription>
                  </Alert>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    onClick={retryResponse}
                  >
                    ניסיון חוזר
                  </Button>
                </div>
              )}
              <div hidden={Boolean(pendingQuestion)}>
                <PromptForm
                  isBusy={isBusy}
                  onSubmit={submitMessage}
                  onStop={() => stop()}
                />
              </div>
            </div>
          </div>
        </div>
        <ProjectSummary {...summaryProps} variant="desktop" />
      </main>
      {review !== "unstarted" && (
        <ProjectReview
          source={briefDraft?.markdown ?? deterministicBrief}
          sourceKey={briefSourceKey}
          draftKey={briefDraft?.key ?? briefSourceKey}
          isGenerating={isGeneratingBrief}
          fallbackUsed={briefDraft?.fallback ?? false}
          onRegenerate={() => {
            if (
              lastExtractedTranscript.current === transcriptKey &&
              !briefDraft?.fallback &&
              briefSourceKey !== briefDraft?.key
            ) {
              setBriefDraft({
                key: briefSourceKey,
                markdown: deterministicBrief,
                fallback: false,
              })
              return
            }
            void generateBriefDraft(deterministicBrief, "regenerate")
          }}
          isOpen={isReviewOpen}
          onBack={() => {
            setReview("closed")
            requestAnimationFrame(() => reviewTrigger.current?.focus())
          }}
        />
      )}
    </>
  )
}
