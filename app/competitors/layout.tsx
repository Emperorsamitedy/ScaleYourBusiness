import type { ReactNode } from "react";
import { PageWords } from "@/components/locale/PageWords";

export default function Layout({ children }: { children: ReactNode }) {
  return <PageWords of="/competitors">{children}</PageWords>;
}
