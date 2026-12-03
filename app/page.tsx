import type { Metadata } from "next"
import { connection } from "next/server"

import { getChatModels } from "@/lib/models"
import { Chat } from "@/components/chat"

export const metadata: Metadata = {
  title: "PlanIQ | אפיון פרויקטים",
  description: "כלי לאפיון פרויקטים באמצעות שאלות הבהרה מותאמות.",
}

export default async function Page() {
  await connection()
  return (
    <Chat models={getChatModels(Boolean(process.env.GEMINI_API_KEY?.trim()))} />
  )
}
