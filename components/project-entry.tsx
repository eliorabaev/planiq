"use client"

import * as React from "react"
import Image from "next/image"

import { Suggestions } from "@/components/suggestions"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

export function ProjectEntry({
  onSubmit,
}: {
  onSubmit: (text: string) => void
}) {
  const [description, setDescription] = React.useState("")
  const [hasError, setHasError] = React.useState(false)
  const descriptionId = React.useId()
  const errorId = `${descriptionId}-error`
  const descriptionRef = React.useRef<HTMLTextAreaElement>(null)

  function updateDescription(value: string) {
    setDescription(value)
    if (value.trim()) setHasError(false)
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = description.trim()

    if (!text) {
      setHasError(true)
      descriptionRef.current?.focus()
      return
    }

    onSubmit(text)
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid min-h-full max-w-6xl content-center items-center gap-12 px-4 py-10 sm:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:px-10 lg:py-16">
        <div className="max-w-[45rem] min-w-0">
          <h1 className="text-[clamp(2.25rem,7vw,4.5rem)] leading-[1.13] font-black">
            מבקשות כלליות{" "}
            <span className="block text-primary">לדרישות ברורות.</span>
          </h1>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
            ספרו לנו איזה פרויקט אתם מתכננים, ונעזור לכם להגדיר אותו באמצעות
            שאלות מותאמות.
          </p>
          <form onSubmit={handleSubmit} noValidate className="mt-8 space-y-4">
            <div className="space-y-2">
              <label htmlFor={descriptionId} className="block font-semibold">
                איזה פרויקט תרצו לתכנן?
              </label>
              <Textarea
                id={descriptionId}
                ref={descriptionRef}
                dir={description.trim() ? "auto" : "rtl"}
                required
                value={description}
                onChange={(event) => updateDescription(event.target.value)}
                aria-invalid={hasError || undefined}
                aria-describedby={hasError ? errorId : undefined}
                placeholder="לדוגמה: בניית בית פרטי, פיתוח אפליקציה או שיפור תהליך בארגון"
                className="min-h-28 rounded-lg border-input bg-card px-3 py-3 text-start leading-relaxed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:text-base"
              />
              {hasError && (
                <p
                  id={errorId}
                  role="alert"
                  className="text-sm text-destructive"
                >
                  ספרו לנו בקצרה איזה פרויקט תרצו לתכנן.
                </p>
              )}
            </div>
            <Suggestions
              onSelect={(text) => {
                updateDescription(text)
                descriptionRef.current?.focus()
              }}
            />
            <Button
              type="submit"
              className="h-11 rounded-lg px-5 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              בואו נתחיל
            </Button>
          </form>
        </div>
        <Image
          src="/images/questions-to-requirements.webp"
          alt=""
          width={1448}
          height={1086}
          sizes="(min-width: 64rem) 22rem, 0px"
          className="hidden h-auto w-full max-w-88 lg:block"
        />
      </div>
    </main>
  )
}
