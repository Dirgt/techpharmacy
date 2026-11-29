import type { Metadata } from "next";
import { Inter, Outfit } from "next/font/google";
import { SCRIPT_TAMANO_LETRA } from "@/lib/preferencias/tamano-letra";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "TechPharmacy | Gestión Farmacéutica",
  description: "Sistema avanzado de gestión para droguerías y farmacias",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${inter.variable} ${outfit.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Tamaño de letra elegido en Mi Perfil: se aplica antes de pintar para que no salte. */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_TAMANO_LETRA }} />
      </head>
      <body className="min-h-full bg-slate-950 font-sans selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
