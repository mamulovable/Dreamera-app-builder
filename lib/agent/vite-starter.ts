import type { AppPlan, PlannedScreen } from "@/lib/agent-protocol"
import { vitePageComponentName, vitePagePath } from "@/lib/agent-protocol"

/** Fixed Vite + React + Tailwind starter every Website v3 project begins from. */
export function viteStarterFiles(plan: AppPlan): Record<string, string> {
  const brand = plan.appName
  const { primaryColor, accentColor, backgroundColor, mode } = plan.design
  const text = mode === "dark" ? "#F8FAFC" : "#0F172A"
  const muted = mode === "dark" ? "#94A3B8" : "#64748B"
  const surface = mode === "dark" ? "#1E293B" : "#FFFFFF"

  return {
    "package.json": `${JSON.stringify(
      {
        name: brand.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "website",
        private: true,
        version: "0.0.0",
        type: "module",
        scripts: {
          dev: "vite",
          build: "tsc -b && vite build",
          preview: "vite preview",
        },
        dependencies: {
          clsx: "^2.1.1",
          "lucide-react": "^0.475.0",
          react: "^19.0.0",
          "react-dom": "^19.0.0",
          "react-router-dom": "^7.1.0",
          "tailwind-merge": "^3.0.1",
        },
        devDependencies: {
          "@tailwindcss/vite": "^4.0.0",
          "@types/node": "^22.10.0",
          "@types/react": "^19.0.0",
          "@types/react-dom": "^19.0.0",
          "@vitejs/plugin-react": "^4.3.4",
          autoprefixer: "^10.4.20",
          postcss: "^8.4.49",
          tailwindcss: "^4.0.0",
          typescript: "~5.7.2",
          vite: "^6.0.0",
        },
      },
      null,
      2
    )}\n`,

    "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
`,

    "tsconfig.json": `${JSON.stringify(
      {
        files: [],
        references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }],
        compilerOptions: {
          baseUrl: ".",
          paths: { "@/*": ["./src/*"] },
        },
      },
      null,
      2
    )}\n`,

    "tsconfig.app.json": `${JSON.stringify(
      {
        compilerOptions: {
          tsBuildInfoFile: "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
          target: "ES2022",
          useDefineForClassFields: true,
          lib: ["ES2022", "DOM", "DOM.Iterable"],
          module: "ESNext",
          skipLibCheck: true,
          moduleResolution: "bundler",
          allowImportingTsExtensions: true,
          isolatedModules: true,
          moduleDetection: "force",
          noEmit: true,
          jsx: "react-jsx",
          strict: true,
          noUnusedLocals: true,
          noUnusedParameters: true,
          noFallthroughCasesInSwitch: true,
          noUncheckedSideEffectImports: true,
          baseUrl: ".",
          paths: { "@/*": ["./src/*"] },
        },
        include: ["src"],
      },
      null,
      2
    )}\n`,

    "tsconfig.node.json": `${JSON.stringify(
      {
        compilerOptions: {
          tsBuildInfoFile: "./node_modules/.tmp/tsconfig.node.tsbuildinfo",
          target: "ES2023",
          lib: ["ES2023"],
          module: "ESNext",
          skipLibCheck: true,
          moduleResolution: "bundler",
          allowImportingTsExtensions: true,
          isolatedModules: true,
          moduleDetection: "force",
          noEmit: true,
          strict: true,
          noUnusedLocals: true,
          noUnusedParameters: true,
          noFallthroughCasesInSwitch: true,
          noUncheckedSideEffectImports: true,
          types: ["node"],
        },
        include: ["vite.config.ts"],
      },
      null,
      2
    )}\n`,

    "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(brand)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,

    "src/index.css": `@import "tailwindcss";

@theme {
  --font-sans: "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Instrument Serif", ui-serif, Georgia, serif;
  --color-background: ${backgroundColor};
  --color-surface: ${surface};
  --color-foreground: ${text};
  --color-muted: ${muted};
  --color-primary: ${primaryColor};
  --color-primary-foreground: ${mode === "dark" ? "#0B1220" : "#FFFFFF"};
  --color-accent: ${accentColor};
}

@layer base {
  html {
    scroll-behavior: smooth;
  }
  body {
    @apply m-0 min-h-screen bg-background font-sans text-foreground antialiased;
  }
}
`,

    "src/vite-env.d.ts": `/// <reference types="vite/client" />
`,

    "src/main.tsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);
`,

    "src/App.tsx": `import { Route, Routes } from "react-router-dom";

import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { SITE_PAGES } from "@/site-pages";

export default function App() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="flex-1">
        <Routes>
          {SITE_PAGES.map((page) => (
            <Route key={page.path} path={page.path} element={<page.Component />} />
          ))}
        </Routes>
      </main>
      <SiteFooter />
    </div>
  );
}
`,

    "src/site-pages.tsx": sitePagesModule([]),

    "src/lib/utils.ts": `import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
`,

    "src/lib/site.ts": `export const site = {
  name: ${JSON.stringify(brand)},
  tagline: ${JSON.stringify(plan.tagline)},
  summary: ${JSON.stringify(plan.summary)},
} as const;
`,

    "src/components/ui/button.tsx": `import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
};

export function Button({ className, variant = "primary", ...props }: Props) {
  return (
    <button
      className={cn(
        "inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-50",
        variant === "primary" && "bg-primary text-primary-foreground hover:opacity-90",
        variant === "secondary" && "border border-foreground/15 bg-surface text-foreground hover:bg-foreground/5",
        variant === "ghost" && "text-foreground hover:bg-foreground/5",
        className
      )}
      {...props}
    />
  );
}
`,

    "src/components/SiteHeader.tsx": `import { Menu, X } from "lucide-react";
import { useState } from "react";
import { Link, NavLink } from "react-router-dom";

import { site } from "@/lib/site";
import { SITE_NAV } from "@/site-pages";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const cta = SITE_NAV.find((item) => item.cta) ?? null;

  return (
    <header className="sticky top-0 z-40 border-b border-foreground/10 bg-surface/80 backdrop-blur-md">
      <div className="mx-auto flex h-[4.75rem] max-w-6xl items-center justify-between gap-6 px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-3" onClick={() => setOpen(false)}>
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-sm font-bold text-primary-foreground">
            {site.name.charAt(0).toUpperCase()}
          </span>
          <span className="text-lg font-bold tracking-tight">{site.name}</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {SITE_NAV.filter((item) => !item.cta).map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                cn(
                  "rounded-full px-3.5 py-2 text-sm font-semibold text-muted transition hover:text-foreground",
                  isActive && "bg-primary/10 text-foreground"
                )
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          {cta ? (
            <Link
              to={cta.path}
              className="inline-flex h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
            >
              {cta.label}
            </Link>
          ) : null}
        </div>

        <button
          type="button"
          className="inline-flex size-11 items-center justify-center rounded-full border border-foreground/10 md:hidden"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
      </div>

      {open ? (
        <div className="border-t border-foreground/10 bg-surface px-6 py-4 md:hidden">
          <div className="flex flex-col gap-2">
            {SITE_NAV.map((item) => (
              <Link
                key={item.path}
                to={item.path}
                className="rounded-xl px-3 py-3 text-sm font-semibold text-foreground hover:bg-foreground/5"
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </header>
  );
}
`,

    "src/components/SiteFooter.tsx": `import { Link } from "react-router-dom";

import { site } from "@/lib/site";
import { SITE_NAV } from "@/site-pages";

export function SiteFooter() {
  return (
    <footer className="border-t border-foreground/10 bg-surface">
      <div className="mx-auto grid max-w-6xl gap-10 px-6 py-16 md:grid-cols-[1.4fr_1fr] lg:px-8">
        <div className="space-y-3">
          <p className="text-xl font-bold tracking-tight">{site.name}</p>
          <p className="max-w-md text-sm leading-6 text-muted">{site.tagline}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {SITE_NAV.map((item) => (
            <Link key={item.path} to={item.path} className="text-sm font-semibold text-foreground hover:text-primary">
              {item.label}
            </Link>
          ))}
        </div>
      </div>
      <div className="border-t border-foreground/10">
        <p className="mx-auto max-w-6xl px-6 py-5 text-xs text-muted lg:px-8">
          © {new Date().getFullYear()} {site.name}. Built with Dreamera Website v3.
        </p>
      </div>
    </footer>
  );
}
`,

    "vercel.json": `${JSON.stringify(
      {
        rewrites: [{ source: "/(.*)", destination: "/index.html" }],
      },
      null,
      2
    )}\n`,

    "README.md": `# ${brand}

Vite + React + TypeScript + Tailwind starter (Website v3).

\`\`\`bash
npm install
npm run dev
npm run build
\`\`\`

Edit pages under \`src/pages/\`. Shared chrome lives in \`src/components/\`.
Vercel can deploy this folder as a Vite app. \`vercel.json\` sends client routes back to \`index.html\`.
`,

    ".gitignore": `node_modules
dist
.DS_Store
*.local
`,
  }
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

/** Regenerates the route registry from planned pages that are ready to import. */
export function sitePagesModule(screens: PlannedScreen[], readySlugs?: Iterable<string>) {
  const ready = readySlugs ? new Set(readySlugs) : null
  const included = screens
    .map((screen, index) => ({ screen, index }))
    .filter(({ screen, index }) => index === 0 || !ready || ready.has(screen.id))

  if (included.length === 0) {
    return `import type { ComponentType } from "react";

export type SitePage = {
  path: string;
  label: string;
  Component: ComponentType;
  cta?: boolean;
};

export const SITE_PAGES: SitePage[] = [];
export const SITE_NAV: Omit<SitePage, "Component">[] = [];
`
  }

  const imports = included
    .map(({ screen, index }) => {
      const name = vitePageComponentName(screen.id, index)
      const file = vitePagePath(screen.id, index).replace(/^src\//, "./").replace(/\.tsx$/, "")
      return `import ${name} from "${file}";`
    })
    .join("\n")

  const pages = included
    .map(({ screen, index }) => {
      const name = vitePageComponentName(screen.id, index)
      const path = index === 0 ? "/" : `/${screen.id}`
      const cta = screen.id === "sign-in" || screen.id === "contact" || /book|start/i.test(screen.id)
      return `  { path: ${JSON.stringify(path)}, label: ${JSON.stringify(screen.tab?.label ?? screen.name)}, Component: ${name}, cta: ${cta ? "true" : "false"} }`
    })
    .join(",\n")

  return `${imports}
import type { ComponentType } from "react";

export type SitePage = {
  path: string;
  label: string;
  Component: ComponentType;
  cta?: boolean;
};

export const SITE_PAGES: SitePage[] = [
${pages}
];

export const SITE_NAV: Omit<SitePage, "Component">[] = SITE_PAGES.map(({ path, label, cta }) => ({ path, label, cta }));
`
}

/** Placeholder Home page so the starter runs before pages are generated. */
export function placeholderHomePage(plan: AppPlan) {
  return `export default function Home() {
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-6xl gap-12 px-6 py-24 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:px-8 lg:py-28">
        <div className="space-y-6">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-primary">${escapeJsx(plan.appName)}</p>
          <h1 className="max-w-xl font-display text-5xl leading-[1.05] tracking-tight text-foreground md:text-6xl lg:text-7xl">
            ${escapeJsx(plan.tagline)}
          </h1>
          <p className="max-w-lg text-lg leading-8 text-muted">${escapeJsx(plan.summary)}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <a href="#get-started" className="inline-flex h-12 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground">
              Get started
            </a>
            <a href="#learn" className="inline-flex h-12 items-center rounded-full border border-foreground/15 px-6 text-sm font-semibold text-foreground">
              Learn more
            </a>
          </div>
        </div>
        <div className="relative min-h-[22rem] overflow-hidden rounded-[2rem] bg-primary/15 ring-1 ring-foreground/10">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.35),transparent_55%)]" />
          <div className="absolute bottom-6 left-6 right-6 rounded-2xl bg-surface/90 p-5 shadow-xl backdrop-blur">
            <p className="text-sm font-semibold text-foreground">Your site starter is ready</p>
            <p className="mt-1 text-sm text-muted">Pages are being designed one at a time on top of this Vite template.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
`
}

function escapeJsx(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$/g, "\\$")
}

/** Merge starter + updated registry for the current plan screens. */
export function materializeViteSite(plan: AppPlan): Record<string, string> {
  const files = viteStarterFiles(plan)
  // Only Home exists until later pages are generated.
  files["src/site-pages.tsx"] = sitePagesModule(plan.screens, [])
  files["src/pages/Home.tsx"] = placeholderHomePage(plan)
  return repairViteDeployFiles(files)
}

const VITE_ENV_DTS = `/// <reference types="vite/client" />
`

const VERCEL_JSON = `${JSON.stringify(
  {
    rewrites: [{ source: "/(.*)", destination: "/index.html" }],
  },
  null,
  2
)}\n`

/**
 * Older Website v3 starters omitted the files `tsc -b` needs on Vercel:
 * Vite client types for CSS imports, and Node types for vite.config.ts.
 */
export function repairViteDeployFiles(files: Record<string, string>): Record<string, string> {
  const next = { ...files }
  if (!next["src/vite-env.d.ts"]) next["src/vite-env.d.ts"] = VITE_ENV_DTS
  if (!next["vercel.json"]) next["vercel.json"] = VERCEL_JSON

  if (next["package.json"]) {
    try {
      const pkg = JSON.parse(next["package.json"]) as {
        devDependencies?: Record<string, string>
      }
      pkg.devDependencies = { ...(pkg.devDependencies ?? {}) }
      if (!pkg.devDependencies["@types/node"]) pkg.devDependencies["@types/node"] = "^22.10.0"
      next["package.json"] = `${JSON.stringify(pkg, null, 2)}\n`
    } catch {
      // Leave a hand-edited package.json alone if it is no longer valid JSON.
    }
  }

  if (next["tsconfig.node.json"]) {
    try {
      const tsconfig = JSON.parse(next["tsconfig.node.json"]) as {
        compilerOptions?: { types?: string[] }
      }
      tsconfig.compilerOptions = { ...(tsconfig.compilerOptions ?? {}) }
      if (!tsconfig.compilerOptions.types?.includes("node")) {
        tsconfig.compilerOptions.types = [...(tsconfig.compilerOptions.types ?? []), "node"]
      }
      next["tsconfig.node.json"] = `${JSON.stringify(tsconfig, null, 2)}\n`
    } catch {
      // Leave a hand-edited tsconfig alone if it is no longer valid JSON.
    }
  }

  return next
}
