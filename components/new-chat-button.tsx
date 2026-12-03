import { PlusIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

export function NewChatButton() {
  return (
    <Button
      variant="outline"
      className="h-11 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      // eslint-disable-next-line @next/next/no-html-link-for-pages
      render={<a href="/" />}
      nativeButton={false}
    >
      <PlusIcon aria-hidden="true" />
      פרויקט חדש
    </Button>
  )
}
