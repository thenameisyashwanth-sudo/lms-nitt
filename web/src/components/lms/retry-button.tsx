"use client";
import { RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

export function RetryButton({ className, onRetry }: { className?: string; onRetry?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button type="button" variant="outline" size="sm" className={className} disabled={pending} onClick={() => start(() => (onRetry ? onRetry() : router.refresh()))}><RotateCw className={pending ? "animate-spin" : undefined} /> Try again</Button>;
}
