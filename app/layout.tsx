import type { Metadata } from 'next'
import '../src/index.css'

export const metadata: Metadata = {
  title: 'MOSAIC - Online Card Game',
  description: 'Playtest MOSAIC online with 2-4 friends in a private room.',
  icons: {
    icon: '/favicon.svg',
    shortcut: '/favicon.svg',
  },
  openGraph: {
    title: 'MOSAIC - Online Card Game',
    description: 'Gather the symbols. Complete the pattern. Change the table.',
    images: ['/og.png'],
  },
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
