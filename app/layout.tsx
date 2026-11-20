import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Foco · Produtividade', description: 'Seu trabalho, em perspectiva. Chamados e apontamentos em um só lugar.' };
export default function RootLayout({children}: {children: React.ReactNode}) { return <html lang="pt-BR"><body>{children}</body></html>; }
