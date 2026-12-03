import { DirectionProvider } from "@base-ui/react/direction-provider"
import { Geist_Mono, Heebo } from "next/font/google"

import "./globals.css"
import { SiteHeader } from "@/components/site-header"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const heebo = Heebo({
  subsets: ["hebrew", "latin"],
  variable: "--font-heebo",
})

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="he"
      dir="rtl"
      className={cn("antialiased", heebo.variable, fontMono.variable)}
    >
      <body>
        <DirectionProvider direction="rtl">
          <TooltipProvider>
            <div className="flex h-svh flex-col">
              <SiteHeader />
              {children}
            </div>
          </TooltipProvider>
        </DirectionProvider>
      </body>
    </html>
  )
}
