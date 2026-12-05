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

export function ProjectReview({
  source,
  isOpen,
  onBack,
}: {
  source: string
  isOpen: boolean
  onBack: () => void
}) {
  const [draft, setDraft] = useState({ source, text: source, approved: false })
  const [editing, setEditing] = useState(false)
  const [feedback, setFeedback] = useState("")
  const heading = useRef<HTMLHeadingElement>(null)
  const editorId = useId()
  const needsRefresh = source !== draft.source
  const approved = draft.approved && !needsRefresh
  const canExport = Boolean(draft.text.trim()) && !needsRefresh
  const status = approved ? "אושר על ידיכם" : "טיוטה לבדיקה"
  const exportText = `> ${status}\n\n${draft.text.trim()}\n`
  const defaultHeading = `# ${PROJECT_BRIEF_TITLE}\n`
  const preview = draft.text.startsWith(defaultHeading)
    ? draft.text.slice(defaultHeading.length)
    : draft.text

  useEffect(() => {
    if (isOpen) heading.current?.focus()
  }, [isOpen])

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
            {PROJECT_BRIEF_TITLE}
          </h1>
          <p
            role="status"
            className="text-sm font-semibold text-brand-red-dark"
          >
            {status}
          </p>
        </div>

        {needsRefresh && (
          <div className="space-y-2 border-s-2 border-border ps-3">
            <p className="text-sm text-muted-foreground">
              פרטי הפרויקט השתנו. כדי לאשר או לייצא, יש לעדכן את הטיוטה.
              {draft.text !== draft.source && " העדכון יחליף את העריכות שלכם."}
            </p>
            <Button
              variant="outline"
              type="button"
              className={actionClassName}
              onClick={() => {
                setDraft({ source, text: source, approved: false })
                setFeedback("")
                heading.current?.focus()
              }}
            >
              החלפת הטיוטה בגרסה מעודכנת
            </Button>
          </div>
        )}

        <Button
          variant="outline"
          type="button"
          className={actionClassName}
          onClick={() => setEditing(!editing)}
        >
          {editing ? "תצוגת המסמך" : "עריכת המסמך"}
        </Button>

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
              value={draft.text}
              onChange={(event) => {
                setDraft({
                  ...draft,
                  text: event.currentTarget.value,
                  approved: false,
                })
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
              setDraft({ ...draft, approved: true })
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
