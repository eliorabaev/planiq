import Image from "next/image"
import Link from "next/link"

import { NewChatButton } from "@/components/new-chat-button"

export function SiteBrand({ large = false }: { large?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex flex-col leading-tight">
        <bdi
          lang="en"
          dir="ltr"
          className={
            large ? "text-2xl font-bold sm:text-3xl" : "text-lg font-bold"
          }
        >
          Plan<span className="text-brand-red-dark">IQ</span>
        </bdi>
        <span
          className={
            large
              ? "text-sm text-muted-foreground"
              : "text-xs text-muted-foreground"
          }
        >
          אפיון פרויקטים
        </span>
      </span>
      <span
        className={
          large
            ? "relative size-16 shrink-0 sm:size-20"
            : "relative size-11 shrink-0 sm:size-[3.25rem]"
        }
      >
        <Image
          src="/images/logo.png"
          alt=""
          fill
          sizes={
            large
              ? "(min-width: 640px) 120px, 96px"
              : "(min-width: 640px) 78px, 66px"
          }
          className="object-cover"
        />
      </span>
    </span>
  )
}

export function SiteHeader() {
  return (
    <header className="border-b border-divider">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-1.5 sm:px-6 lg:px-10">
        <Link
          href="/"
          className="flex rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <SiteBrand />
        </Link>
        <NewChatButton />
      </div>
    </header>
  )
}
