import type { Metadata } from "next"
import { connection } from "next/server"

import { CHAT_UNAVAILABLE_MESSAGE, getChatModels } from "@/lib/models"
import { Chat } from "@/components/chat"
import { Alert, AlertTitle } from "@/components/ui/alert"

export const metadata: Metadata = {
  title: "PlanIQ | אפיון פרויקטים",
  description: "כלי לאפיון פרויקטים באמצעות שאלות הבהרה מותאמות.",
}

export default async function Page() {
  await connection()
  const models = getChatModels(
    Boolean(process.env.GEMINI_API_KEY?.trim()),
    process.env.NODE_ENV === "production"
  )
  if (models.length === 0) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 items-center px-4">
        <Alert className="text-start">
          <AlertTitle>{CHAT_UNAVAILABLE_MESSAGE}</AlertTitle>
        </Alert>
      </main>
    )
  }
  return <Chat models={models} />
}
