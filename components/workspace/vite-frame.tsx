"use client"

import * as React from "react"

import type { PreviewFile } from "@/lib/preview-protocol"
import { cn } from "@/lib/utils"

/**
 * Preview for Website v3. The sandbox cannot run Vite, so this iframe loads
 * React + Babel + Tailwind from CDNs and evaluates the starter + page files.
 */
export function ViteFrame({
  files,
  interactive = true,
  title,
  reloadSignal = 0,
  className,
}: {
  files: PreviewFile[]
  interactive?: boolean
  title: string
  reloadSignal?: number
  className?: string
}) {
  const srcDoc = React.useMemo(() => vitePreviewDocument(files), [files])

  return (
    <iframe
      key={reloadSignal}
      title={title}
      sandbox="allow-scripts allow-popups"
      srcDoc={srcDoc}
      className={cn("size-full border-0 bg-white", !interactive && "pointer-events-none", className)}
    />
  )
}

export function viteFiles(files: PreviewFile[]) {
  return files.filter((file) => file.path !== "README.md" && file.path !== ".gitignore")
}

function vitePreviewDocument(files: PreviewFile[]) {
  const map = Object.fromEntries(files.map((file) => [file.path.replace(/^\.\//, ""), file.code]))
  const css = map["src/index.css"] ?? ""
  const pages = Object.entries(map)
    .filter(([path]) => path.startsWith("src/pages/") && path.endsWith(".tsx"))
    .map(([path, code]) => {
      const name = path.slice("src/pages/".length, -".tsx".length)
      return { name, code, route: name === "Home" ? "/" : `/${toKebab(name)}` }
    })
    .sort((a, b) => (a.route === "/" ? -1 : b.route === "/" ? 1 : a.route.localeCompare(b.route)))

  const themeVars = extractThemeVars(css)
  const payload = {
    site: map["src/lib/site.ts"] ?? `export const site = { name: "Site", tagline: "", summary: "" };`,
    utils: map["src/lib/utils.ts"] ?? `export function cn(...c){ return c.filter(Boolean).join(" "); }`,
    button: map["src/components/ui/button.tsx"] ?? defaultButton(),
    header: map["src/components/SiteHeader.tsx"] ?? `export function SiteHeader(){ return null; }`,
    footer: map["src/components/SiteFooter.tsx"] ?? `export function SiteFooter(){ return null; }`,
    app: map["src/App.tsx"] ?? defaultApp(),
    pages,
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<script src="https://cdn.tailwindcss.com"><\/script>
<script>
tailwind.config = {
  theme: {
    extend: {
      colors: {
        background: "var(--color-background)",
        surface: "var(--color-surface)",
        foreground: "var(--color-foreground)",
        muted: "var(--color-muted)",
        primary: "var(--color-primary)",
        "primary-foreground": "var(--color-primary-foreground)",
        accent: "var(--color-accent)"
      },
      fontFamily: {
        sans: ["Plus Jakarta Sans","ui-sans-serif","system-ui","sans-serif"],
        display: ["Instrument Serif","ui-serif","Georgia","serif"]
      }
    }
  }
};
<\/script>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet" />
<style>
:root { ${themeVars} }
body { margin: 0; min-height: 100vh; background: var(--color-background); color: var(--color-foreground); font-family: "Plus Jakarta Sans", system-ui, sans-serif; }
<\/style>
</head>
<body>
<div id="root"></div>
<script crossorigin src="https://unpkg.com/react@19.0.0/umd/react.production.min.js"><\/script>
<script crossorigin src="https://unpkg.com/react-dom@19.0.0/umd/react-dom.production.min.js"><\/script>
<script crossorigin src="https://unpkg.com/@babel/standalone@7.26.9/babel.min.js"><\/script>
<script src="https://unpkg.com/react-router-dom@6.28.0/dist/umd/react-router-dom.production.min.js"><\/script>
<script>
window.__VITE_PAYLOAD__ = ${JSON.stringify(payload).replace(/</g, "\\u003c")};
<\/script>
<script type="text/babel" data-presets="typescript,react">
const React = window.React;
const { useState } = React;
const { createRoot } = ReactDOM;
const { HashRouter, Routes, Route, Link, NavLink } = ReactRouterDOM;
const payload = window.__VITE_PAYLOAD__;

function runModule(source, extras = {}) {
  const cleaned = String(source)
    .replace(/^import\\s+[\\s\\S]*?;\\s*$/gm, "")
    .replace(/import\\s+type\\s+[\\s\\S]*?;\\s*/g, "");
  const transformed = Babel.transform(cleaned, { presets: ["typescript", "react"], filename: "module.tsx" }).code;
  const exports = {};
  const module = { exports };
  const cn = extras.cn || ((...c) => c.filter(Boolean).join(" "));
  const site = extras.site;
  const Button = extras.Button;
  const SITE_NAV = extras.SITE_NAV || [];
  const SITE_PAGES = extras.SITE_PAGES || [];
  const SiteHeader = extras.SiteHeader;
  const SiteFooter = extras.SiteFooter;
  const Menu = (props) => React.createElement("span", props, "☰");
  const X = (props) => React.createElement("span", props, "✕");
  const clsx = (...a) => a.filter(Boolean).join(" ");
  const twMerge = (...a) => a.filter(Boolean).join(" ");
  // eslint-disable-next-line no-eval
  eval(transformed);
  return Object.keys(exports).length ? exports : module.exports;
}

const utilsMod = runModule(payload.utils);
const cn = utilsMod.cn || ((...c) => c.filter(Boolean).join(" "));
const siteMod = runModule(payload.site);
const site = siteMod.site || { name: "Site", tagline: "", summary: "" };
const buttonMod = runModule(payload.button, { cn });
const Button = buttonMod.Button;

const pageComponents = payload.pages.map((page) => {
  const mod = runModule(page.code, { cn, site, Button });
  const Component = mod.default || mod[page.name];
  return { ...page, Component };
}).filter((page) => typeof page.Component === "function");

const SITE_PAGES = pageComponents.map(({ route, name, Component }) => ({
  path: route,
  label: name === "Home" ? "Home" : name.replace(/([a-z])([A-Z])/g, "$1 $2"),
  Component,
  cta: /contact|sign|book|start/i.test(name),
}));
const SITE_NAV = SITE_PAGES.map(({ path, label, cta }) => ({ path, label, cta }));

const headerMod = runModule(payload.header, { cn, site, Button, SITE_NAV, SITE_PAGES });
const footerMod = runModule(payload.footer, { cn, site, Button, SITE_NAV, SITE_PAGES });
const SiteHeader = headerMod.SiteHeader || (() => null);
const SiteFooter = footerMod.SiteFooter || (() => null);

const appMod = runModule(payload.app, { cn, site, Button, SITE_NAV, SITE_PAGES, SiteHeader, SiteFooter });
const App = appMod.default || (() => (
  React.createElement("div", { className: "min-h-screen" },
    React.createElement(SiteHeader),
    React.createElement("main", null,
      React.createElement(Routes, null,
        ...SITE_PAGES.map((page) => React.createElement(Route, { key: page.path, path: page.path, element: React.createElement(page.Component) }))
      )
    ),
    React.createElement(SiteFooter)
  )
));

createRoot(document.getElementById("root")).render(
  React.createElement(HashRouter, null, React.createElement(App))
);
<\/script>
</body>
</html>`
}

function extractThemeVars(css: string) {
  const fallback =
    "--color-background:#F8FAFC;--color-surface:#FFFFFF;--color-foreground:#0F172A;--color-muted:#64748B;--color-primary:#2563EB;--color-primary-foreground:#FFFFFF;--color-accent:#0F172A;"
  const theme = css.match(/@theme\s*\{([\s\S]*?)\}/)
  if (!theme) return fallback
  const lines = theme[1]
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("--"))
    .map((line) => line.replace(/;$/, "") + ";")
  return lines.length > 0 ? lines.join("") : fallback
}

function toKebab(value: string) {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase()
}

function defaultButton() {
  return `export function Button({ className, variant = "primary", ...props }: any) {
  return (
    <button
      className={cn(
        "inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold",
        variant === "primary" && "bg-primary text-primary-foreground",
        className
      )}
      {...props}
    />
  );
}`
}

function defaultApp() {
  return `export default function App() {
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
}`
}
