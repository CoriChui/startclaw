import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { AuthProvider } from "@/lib/auth-context";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "StartClaw.ai",
  description: "Deploy AI-powered Telegram bots in one click. Choose Claude, GPT, or Gemini.",
  openGraph: {
    title: "StartClaw.ai",
    description: "Deploy AI-powered Telegram bots in one click. Choose Claude, GPT, or Gemini.",
    type: "website",
    siteName: "StartClaw.ai",
  },
  twitter: {
    card: "summary_large_image",
    title: "StartClaw.ai",
    description: "Deploy AI-powered Telegram bots in one click. Choose Claude, GPT, or Gemini.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className={`${inter.className} min-h-screen bg-background text-foreground`}>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
