import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Toaster } from "@/client/shared/ui/Toaster";
import { resolvePage } from "./pages";
import "./globals.css";

const queryClient = new QueryClient();

async function start() {
  const page = resolvePage(new URL(window.location.href));
  if (page.kind === "redirect") {
    window.location.replace(page.to);
    return;
  }
  document.title = page.title;
  const element = await page.load();
  const container = document.getElementById("root");
  if (!container) throw new Error("index.html has no #root element");
  createRoot(container).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        {element}
        <Toaster />
      </QueryClientProvider>
    </StrictMode>,
  );
}

void start();
