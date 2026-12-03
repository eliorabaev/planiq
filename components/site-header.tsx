import Image from "next/image"
import Link from "next/link"

import { NewChatButton } from "@/components/new-chat-button"

export function SiteHeader() {
  return (
    <header className="border-b border-divider">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-1.5 sm:px-6 lg:px-10">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex flex-col leading-tight">
            <bdi lang="en" dir="ltr" className="text-lg font-bold">
              Plan<span className="text-brand-red-dark">IQ</span>
            </bdi>
            <span className="text-xs text-muted-foreground">
              אפיון פרויקטים
            </span>
          </span>
          <span className="relative size-11 shrink-0 sm:size-[3.25rem]">
            <Image
              src="/images/logo.png"
              alt=""
              fill
              sizes="(min-width: 640px) 78px, 66px"
              className="object-cover"
            />
          </span>
        </Link>
        <NewChatButton />
      </div>
    </header>
  )
}
