import type { Metadata } from "next"
import { connection } from "next/server"

import { getChatModels } from "@/lib/models"
import { Chat } from "@/components/chat"

export const metadata: Metadata = {
  title: "Chat",
  description:
    "A streaming chat app powered by Gemini and the Vercel AI Gateway.",
}

export default async function Page() {
  await connection()
  return (
    <Chat models={getChatModels(Boolean(process.env.GEMINI_API_KEY?.trim()))} />
  )
}
