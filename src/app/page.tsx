import { Button } from "@/components/ui/button";
import { Sparkles } from "lucide-react";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-50 p-8 text-center">
      <h1 className="text-4xl font-bold tracking-tight text-zinc-900">
        Web Pertamaku
      </h1>
      <p className="max-w-md text-zinc-600">
        Fondasi Next.js 15, Tailwind CSS v3, dan komponen UI siap digunakan.
      </p>
      <Button className="gap-2">
        <Sparkles className="h-4 w-4" />
        Mulai Vibe Coding
      </Button>
    </main>
  );
}