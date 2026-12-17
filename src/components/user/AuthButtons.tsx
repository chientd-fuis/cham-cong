"use client";
import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui";

export function SignOutButton({ callbackUrl = "/login" }: { callbackUrl?: string }) {
  return (
    <Button variant="ghost" onClick={() => signOut({ callbackUrl })}>
      <LogOut size={16} /> Đăng xuất
    </Button>
  );
}
