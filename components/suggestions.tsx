"use client"

import { Button } from "@/components/ui/button"

const suggestions = [
  {
    label: "בנייה",
    prompt: "אני רוצה לבנות בית פרטי למשפחה שלי.",
  },
  {
    label: "פיתוח אפליקציה",
    prompt: "אני רוצה לפתח אפליקציה לקביעת תורים לעסק שלי.",
  },
  {
    label: "הפקת אירוע",
    prompt: "אני רוצה להפיק אירוע לקהילה המקומית.",
  },
  {
    label: "שיפור תהליך בארגון",
    prompt: "אני רוצה לשפר את תהליך קליטת העובדים החדשים בארגון.",
  },
]

export function Suggestions({
  onSelect,
}: {
  onSelect: (prompt: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {suggestions.map((suggestion) => (
        <Button
          key={suggestion.label}
          type="button"
          variant="outline"
          size="sm"
          className="h-11 rounded-full text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => onSelect(suggestion.prompt)}
        >
          {suggestion.label}
        </Button>
      ))}
    </div>
  )
}
