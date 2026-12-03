import { type AskUserToolPart } from "@/tools"

export function AskUserPart({ part }: { part: AskUserToolPart }) {
  if (part.state !== "output-available") {
    return null
  }

  return (
    <dl className="flex min-w-0 flex-col gap-3 border-s border-divider ps-4">
      {part.output.map((entry, index) => (
        <div key={index}>
          <dt dir="auto" className="text-muted-foreground">
            {entry.question}
          </dt>
          <dd className="mt-0.5 text-base font-medium whitespace-pre-wrap">
            <span className="sr-only">התשובה שלכם: </span>
            <span dir="auto" className="block">
              {entry.answer}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  )
}
