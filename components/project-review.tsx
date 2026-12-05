"use client"

import { useEffect, useId, useRef, useState } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"

import { PROJECT_BRIEF_TITLE } from "@/lib/project-brief"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"

const actionClassName = "h-11 rounded-lg"

const previewComponents: Components = {
  p: ({ children }) => <p dir="auto">{children}</p>,
  table: ({ children }) => (
    <div
      className="typeset-scroll"
      role="region"
      aria-label="טבלה במסמך"
      tabIndex={0}
    >
      <table>{children}</table>
    </div>
  ),
  th: ({ children, style }) => (
    <th scope="col" style={style}>
      <bdi>{children}</bdi>
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style}>
      <bdi>{children}</bdi>
    </td>
  ),
  code: ({ className, children }) => (
    <code className={className} dir="auto">
      {children}
    </code>
  ),
  a: ({ href, children, id, title, "aria-label": label }) =>
    href ? (
      <a
        id={id}
        href={href}
        title={title}
        aria-label={label}
        referrerPolicy="no-referrer"
      >
        <bdi>{children}</bdi>
      </a>
    ) : (
      <bdi>{children}</bdi>
    ),
  img: ({ alt }) => <bdi>{alt}</bdi>,
}

function previewUrl(url: string) {
  return /^(?:https?:\/\/|#)/i.test(url) ? url : ""
}

/**
 * Interactive Hebrew RTL review surface for previewing, editing, approving,
 * copying, and exporting the generated project requirements specification.
 */
export function ProjectReview({
  source,
  sourceKey,
  draftKey,
  isGenerating = false,
  fallbackUsed = false,
  onRegenerate,
  isOpen,
  onBack,
}: {
  source: string
  sourceKey?: string
  draftKey?: string
  isGenerating?: boolean
  fallbackUsed?: boolean
  onRegenerate?: () => void
  isOpen: boolean
  onBack: () => void
}) {
  const activeKey = sourceKey ?? source
  // Standalone callers (without onRegenerate) pin the initial source until explicitly refreshed.
  const [pinned, setPinned] = useState({ key: activeKey, text: source })
  const [editedText, setEditedText] = useState<string | null>(null)
  const [approvedText, setApprovedText] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [feedback, setFeedback] = useState("")
  const heading = useRef<HTMLHeadingElement>(null)
  const editorId = useId()

  const baselineKey = onRegenerate ? (draftKey ?? activeKey) : pinned.key
  const baselineText = onRegenerate ? source : pinned.text
  const text = editedText ?? baselineText
  const hasManualEdits = editedText !== null && editedText !== baselineText
  const needsRefresh = activeKey !== baselineKey
  const approved = !needsRefresh && approvedText === text
  const canExport = Boolean(text.trim()) && !needsRefresh && !isGenerating
  const status = approved ? "אושר על ידיכם" : "טיוטה לבדיקה"
  const exportText = `> ${status}\n\n${text.trim()}\n`
  const headingMatch = text.match(/^#\s+([^\n]+)\n?/u)
  const documentTitle = headingMatch?.[1]?.trim() || PROJECT_BRIEF_TITLE
  const preview = headingMatch ? text.slice(headingMatch[0].length) : text

  useEffect(() => {
    if (isOpen) heading.current?.focus()
  }, [isOpen])

  function handleRefresh() {
    setEditedText(null)
    setApprovedText(null)
    setFeedback("")
    if (onRegenerate) {
      onRegenerate()
      return
    }
    setPinned({ key: activeKey, text: source })
    heading.current?.focus()
  }

  async function copyDocument() {
    try {
      await navigator.clipboard.writeText(exportText)
      setFeedback("המסמך הועתק.")
    } catch {
      setFeedback("לא הצלחנו להעתיק את המסמך. אפשר להוריד אותו כקובץ.")
    }
  }

  function downloadDocument() {
    const file = new Blob([exportText], { type: "text/markdown;charset=utf-8" })
    const url = URL.createObjectURL(file)
    const link = document.createElement("a")
    link.href = url
    link.download = "planiq-project-brief.md"
    document.body.append(link)
    try {
      link.click()
    } finally {
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
  }

  return (
    <main hidden={!isOpen} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-10">
        <div className="space-y-2">
          <Button
            variant="ghost"
            type="button"
            className={actionClassName}
            onClick={onBack}
          >
            חזרה לשיחה
          </Button>
          <h1
            ref={heading}
            tabIndex={-1}
            className="text-2xl font-bold sm:text-3xl"
          >
            {documentTitle}
          </h1>
          <p
            role="status"
            className="text-sm font-semibold text-brand-red-dark"
          >
            {status}
          </p>
        </div>

        {isGenerating && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-lg border border-divider bg-card px-4 py-3 text-sm text-muted-foreground"
          >
            <span
              aria-hidden="true"
              className="flex gap-1 text-brand-red-dark"
            >
              <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" />
              <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse motion-safe:[animation-delay:150ms]" />
              <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse motion-safe:[animation-delay:300ms]" />
            </span>
            מנסחים את טיוטת מסמך האפיון…
          </div>
        )}

        {!isGenerating && fallbackUsed && !needsRefresh && (
          <div
            role="status"
            className="space-y-2 border-s-2 border-border ps-3"
          >
            <p className="text-sm text-muted-foreground">
              המסמך נוצר במצב גיבוי דטרמיניסטי משום שניסוח ה־AI לא היה זמין.
              אפשר לערוך, לאשר ולייצא אותו כרגיל
              {onRegenerate ? " או לנסות ניסוח מחדש." : "."}
              {hasManualEdits && onRegenerate
                ? " ניסוח מחדש יחליף את העריכות שלכם."
                : ""}
            </p>
            {onRegenerate && (
              <Button
                variant="outline"
                type="button"
                className={actionClassName}
                onClick={handleRefresh}
              >
                ניסוח מחדש
              </Button>
            )}
          </div>
        )}

        {needsRefresh && (
          <div className="space-y-2 border-s-2 border-border ps-3">
            <p className="text-sm text-muted-foreground">
              פרטי הפרויקט השתנו. כדי לאשר או לייצא, יש לעדכן את הטיוטה.
              {hasManualEdits && " העדכון יחליף את העריכות שלכם."}
            </p>
            <Button
              variant="outline"
              type="button"
              className={actionClassName}
              disabled={isGenerating}
              onClick={handleRefresh}
            >
              החלפת הטיוטה בגרסה מעודכנת
            </Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            type="button"
            className={actionClassName}
            onClick={() => setEditing(!editing)}
          >
            {editing ? "תצוגת המסמך" : "עריכת המסמך"}
          </Button>
          {onRegenerate && !needsRefresh && !fallbackUsed && (
            <Button
              variant="outline"
              type="button"
              className={actionClassName}
              disabled={isGenerating}
              onClick={handleRefresh}
            >
              ניסוח מחדש
            </Button>
          )}
        </div>

        {editing ? (
          <div className="space-y-2">
            <label htmlFor={editorId} className="block text-sm font-semibold">
              תוכן המסמך ב־Markdown
            </label>
            <Textarea
              id={editorId}
              dir="rtl"
              rows={12}
              className="max-h-[65svh] resize-y rounded-lg border-divider bg-card p-4 text-base"
              value={text}
              onChange={(event) => {
                setEditedText(event.currentTarget.value)
                setApprovedText(null)
                setFeedback("")
              }}
            />
          </div>
        ) : (
          <article className="project-review-preview typeset typeset-docs rounded-lg border border-divider bg-card p-4 wrap-anywhere sm:p-6">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={previewComponents}
              urlTransform={previewUrl}
            >
              {preview}
            </ReactMarkdown>
          </article>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className={actionClassName}
            disabled={!canExport || approved}
            onClick={() => {
              setApprovedText(text)
              setFeedback("")
            }}
          >
            אישור המסמך
          </Button>
          <Button
            variant="outline"
            type="button"
            className={actionClassName}
            disabled={!canExport}
            onClick={copyDocument}
          >
            העתקת המסמך
          </Button>
          <Button
            variant="outline"
            type="button"
            className={actionClassName}
            disabled={!canExport}
            onClick={downloadDocument}
          >
            הורדה כ־Markdown
          </Button>
        </div>
        <p role="status" className="text-sm text-muted-foreground">
          {feedback}
        </p>
      </div>
    </main>
  )
}
