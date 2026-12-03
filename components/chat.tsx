"use client"

import { useChat } from "@ai-sdk/react"
import { lastAssistantMessageIsCompleteWithToolCalls } from "ai"
import { ArrowDownIcon } from "lucide-react"
import Image from "next/image"

import { type GatewayModel } from "@/lib/models"
import { type ChatUIMessage } from "@/tools"
import { ChatMessage } from "@/components/chat-message"
import { ProjectEntry } from "@/components/project-entry"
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

export function Chat({ models }: { models: GatewayModel[] }) {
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

  const isBusy = status === "submitted" || status === "streaming"

  const lastMessage = messages.at(-1)
  const pendingQuestion =
    !error && lastMessage?.role === "assistant"
      ? lastMessage.parts.find(
          (part): part is Extract<typeof part, { type: "tool-ask_user" }> =>
            part.type === "tool-ask_user" &&
            (isBusy
              ? part.state === "input-streaming"
              : part.state === "input-available")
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
      <main className="mx-auto flex min-h-0 w-full flex-1 flex-col">
        <div className="mx-auto w-full max-w-3xl px-4 pt-4 pb-2 sm:px-6">
          <h1 className="flex items-center gap-2 border-b border-divider pb-3 text-lg font-bold">
            <Image
              src="/images/clarification-questions.webp"
              alt=""
              width={36}
              height={36}
              className="shrink-0"
            />
            בירור והגדרת דרישות
          </h1>
        </div>
        <MessageScrollerProvider>
          <MessageScroller className="flex-1">
            <MessageScrollerViewport>
              <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-4 px-4 py-4 sm:px-6">
                <div
                  role="log"
                  aria-label="שיחת אפיון הפרויקט"
                  aria-busy={isBusy}
                  className="flex min-w-0 flex-col gap-5"
                >
                  {messages.map((message) => (
                    <MessageScrollerItem
                      key={message.id}
                      messageId={message.id}
                      scrollAnchor={message.role === "user"}
                    >
                      <ChatMessage
                        message={message}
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
                    status === "submitted"
                      ? "text-sm text-muted-foreground"
                      : "sr-only"
                  }
                >
                  {status === "submitted" ? "מכינים את התגובה…" : ""}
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

        <div className="mx-auto w-full max-w-3xl space-y-2 px-4 pb-4 sm:px-6">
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
          <div hidden={pendingQuestion?.state === "input-available"}>
            <PromptForm
              isBusy={isBusy}
              onSubmit={submitMessage}
              onStop={() => stop()}
            />
          </div>
        </div>
      </main>
    </>
  )
}
