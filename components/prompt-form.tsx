"use client"

import * as React from "react"
import { ArrowUpIcon, SquareIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"

export function PromptForm({
  isBusy,
  onSubmit,
  onStop,
}: {
  isBusy: boolean
  onSubmit: (text: string) => void
  onStop: () => void
}) {
  const [input, setInput] = React.useState("")

  function handleSubmit(event?: React.FormEvent) {
    event?.preventDefault()
    const text = input.trim()
    if (!text || isBusy) return
    onSubmit(text)
    setInput("")
  }

  return (
    <form aria-label="מענה לשאלות הבהרה" onSubmit={handleSubmit}>
      <InputGroup className="rounded-lg border-input bg-card">
        <InputGroupTextarea
          aria-label="התשובה שלכם"
          placeholder="כתבו כאן את התשובה שלכם…"
          dir={input.trim() ? "auto" : "rtl"}
          className="max-h-36 overflow-y-auto px-3 py-2.5 text-start md:text-base"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !isBusy &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              handleSubmit()
            }
          }}
        />
        <InputGroupAddon align="block-end" className="justify-end">
          {isBusy ? (
            <InputGroupButton
              type="button"
              size="sm"
              variant="outline"
              className="h-11 rounded-lg"
              onClick={onStop}
            >
              <SquareIcon aria-hidden="true" />
              עצירה
            </InputGroupButton>
          ) : (
            <InputGroupButton
              type="submit"
              size="sm"
              variant="default"
              className="h-11 rounded-lg"
              disabled={!input.trim()}
            >
              <ArrowUpIcon aria-hidden="true" />
              שליחה
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}
