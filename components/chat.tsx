"use client"

import { useChat } from "@ai-sdk/react"
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai"
import { ArrowDownIcon } from "lucide-react"
import Image from "next/image"
import { useRef, useState } from "react"

import { type GatewayModel } from "@/lib/models"
import { buildProjectBrief } from "@/lib/project-brief"
import { readProjectState } from "@/lib/project-state"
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

  const requestOptions = { body: { model: models[0]?.id } }

  function submitMessage(text: string) {
    return sendMessage({ text }, requestOptions)
  }

  if (messages.length === 0) {
    return <ProjectEntry onSubmit={submitMessage} />
  }

  const { fields } = readProjectState(messages)
  const isBusy = status === "submitted" || status === "streaming"
  const isReviewOpen = review === "open"

  const description =
    messages
      .find(({ role }) => role === "user")
      ?.parts.flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("") ?? ""

  const lastMessage = messages.at(-1)
  const pendingQuestion =
    !isBusy && !error && lastMessage?.role === "assistant"
      ? lastMessage.parts.find(
          (part): part is Extract<typeof part, { type: "tool-ask_user" }> =>
            part.type === "tool-ask_user" && part.state === "input-available"
        )
      : undefined

  function retryResponse() {
    if (!lastMessage) return

    const lastAnswerIndex = lastMessage.parts.findLastIndex(
      (part) =>
        part.type === "tool-ask_user" && part.state === "output-available"
    )

    // Regenerating drops the last assistant message, including its tool answers.
    if (lastAnswerIndex === -1) return regenerate(requestOptions)

    setMessages([
      ...messages.slice(0, -1),
      {
        ...lastMessage,
        parts: lastMessage.parts.slice(0, lastAnswerIndex + 1),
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
                  disabled={isBusy}
                  onClick={() => setReview("open")}
                >
                  {review === "unstarted" ? "יצירת טיוטה" : "פתיחת המסמך"}
                </Button>
              </div>
              <ProjectSummary fields={fields} variant="mobile" />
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
        <ProjectSummary fields={fields} variant="desktop" />
      </main>
      {review !== "unstarted" && (
        <ProjectReview
          source={buildProjectBrief({
            description,
            fields,
            openQuestions:
              pendingQuestion?.state === "input-available"
                ? pendingQuestion.input.questions.map(
                    ({ question }) => question
                  )
                : [],
          })}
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
