import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vanish — Vancouver Hide & Seek",
  description: "Two to four players. Two teams. One city. Turn Vancouver into your next great game of hide and seek.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
