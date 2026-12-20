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
  route = "/",
  className,
}: {
  files: PreviewFile[]
  interactive?: boolean
  title: string
  reloadSignal?: number
  /** Page to open first. Canvas cards pass the screen route. */
  route?: string
  className?: string
}) {
  const srcDoc = React.useMemo(() => vitePreviewDocument(files, route), [files, route])

  return (
    <iframe
      key={`${route}:${reloadSignal}`}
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

function vitePreviewDocument(files: PreviewFile[], route = "/") {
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
    route: route || "/",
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
#preview-error { margin: 0; padding: 24px; white-space: pre-wrap; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; color: #991b1b; }
<\/style>
</head>
<body>
<div id="root"></div>
<script>
window.__vitePreviewFailed = false;
function showPreviewError(error) {
  window.__vitePreviewFailed = true;
  var root = document.getElementById("root");
  if (!root) return;
  var message = error && error.stack ? error.stack : String(error || "Preview failed");
  root.innerHTML = '<pre id="preview-error"></pre>';
  root.firstChild.textContent = message;
}
window.addEventListener("error", function (event) {
  if (!window.__vitePreviewFailed) showPreviewError(event.error || event.message);
});
setTimeout(function () {
  var root = document.getElementById("root");
  if (!window.__vitePreviewFailed && root && !root.childNodes.length) {
    showPreviewError("The site preview did not start. Reload and try again.");
  }
}, 8000);
<\/script>
<script crossorigin src="https://cdn.jsdelivr.net/npm/react@18.3.1/umd/react.production.min.js"><\/script>
<script crossorigin src="https://cdn.jsdelivr.net/npm/react-dom@18.3.1/umd/react-dom.production.min.js"><\/script>
<script crossorigin src="https://cdn.jsdelivr.net/npm/@babel/standalone@7.26.9/babel.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/@remix-run/router@1.23.0/dist/router.umd.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/react-router@6.30.1/dist/umd/react-router.production.min.js"><\/script>
<script src="https://cdn.jsdelivr.net/npm/react-router-dom@6.30.1/dist/umd/react-router-dom.production.min.js"><\/script>
<script>
window.__VITE_PAYLOAD__ = ${JSON.stringify(payload).replace(/</g, "\\u003c")};
<\/script>
<script>
(function () {
  try {
    if (!window.React || !window.ReactDOM || !window.Babel || !window.ReactRouterDOM || !window.ReactRouter || !window.RemixRouter) {
      throw new Error("Preview runtime failed to load. Check the network and reload.");
    }
    const React = window.React;
    const { useState, useEffect, useMemo, useRef, useCallback } = React;
    const { createRoot } = ReactDOM;
    const { MemoryRouter, Routes, Route, Link, NavLink, useNavigate, useLocation, useParams } = ReactRouterDOM;
    const payload = window.__VITE_PAYLOAD__;

    function flattenClass(value, out) {
      if (!value) return;
      if (Array.isArray(value)) {
        value.forEach(function (item) { flattenClass(item, out); });
        return;
      }
      if (typeof value === "string" || typeof value === "number") out.push(String(value));
    }
    function joinClasses() {
      const out = [];
      for (let i = 0; i < arguments.length; i++) flattenClass(arguments[i], out);
      return out.join(" ");
    }

    function stripImports(source) {
      return String(source)
        .replace(/^\\s*import\\s+type\\s+[\\s\\S]*?from\\s+['"][^'"]+['"]\\s*;?/gm, "")
        .replace(/^\\s*import\\s+[\\s\\S]*?from\\s+['"][^'"]+['"]\\s*;?/gm, "")
        .replace(/^\\s*import\\s+['"][^'"]+['"]\\s*;?/gm, "");
    }

    function lucideLocals(source) {
      const names = [];
      const pattern = /import\\s+(?:type\\s+)?\\{([^}]+)\\}\\s+from\\s+['"]lucide-react['"]/g;
      let match;
      while ((match = pattern.exec(source))) {
        match[1].split(",").forEach(function (part) {
          const cleaned = part.trim().replace(/^type\\s+/, "");
          if (!cleaned) return;
          const bits = cleaned.split(/\\s+as\\s+/);
          const local = (bits[1] || bits[0] || "").trim();
          if (local) names.push(local);
        });
      }
      return names;
    }

    function lucideStub(name) {
      return function LucideIcon(props) {
        return React.createElement(
          "span",
          Object.assign({ "aria-hidden": true, "data-icon": name }, props),
          name === "X" ? "✕" : name === "Menu" ? "☰" : "●"
        );
      };
    }

    function runModule(source, extras) {
      extras = extras || {};
      const cleaned = stripImports(source);
      const transformed = Babel.transform(cleaned, {
        filename: "module.tsx",
        presets: [
          ["env", { modules: "commonjs", targets: { esmodules: true } }],
          "react",
          "typescript",
        ],
      }).code;
      const exports = {};
      const module = { exports: exports };
      const fallbackCn = joinClasses;
      const icons = {};
      lucideLocals(source).forEach(function (name) {
        icons[name] = lucideStub(name);
      });
      const bindings = Object.assign({}, icons, {
        exports: exports,
        module: module,
        React: React,
        ReactDOM: ReactDOM,
        cn: extras.cn || fallbackCn,
        site: extras.site,
        Button: extras.Button,
        SITE_NAV: extras.SITE_NAV || [],
        SITE_PAGES: extras.SITE_PAGES || [],
        SiteHeader: extras.SiteHeader,
        SiteFooter: extras.SiteFooter,
        clsx: joinClasses,
        twMerge: joinClasses,
        useState: useState,
        useEffect: useEffect,
        useMemo: useMemo,
        useRef: useRef,
        useCallback: useCallback,
        MemoryRouter: MemoryRouter,
        Routes: Routes,
        Route: Route,
        Link: Link,
        NavLink: NavLink,
        useNavigate: useNavigate,
        useLocation: useLocation,
        useParams: useParams,
      });
      const keys = Object.keys(bindings);
      const runner = new Function(keys.join(","), transformed);
      runner.apply(null, keys.map(function (key) { return bindings[key]; }));
      return Object.keys(exports).length ? exports : module.exports;
    }

    const utilsMod = runModule(payload.utils);
    const cn = utilsMod.cn || joinClasses;
    const siteMod = runModule(payload.site);
    const site = siteMod.site || { name: "Site", tagline: "", summary: "" };
    const buttonMod = runModule(payload.button, { cn: cn });
    const Button = buttonMod.Button;

    const pageComponents = payload.pages.map(function (page) {
      const mod = runModule(page.code, { cn: cn, site: site, Button: Button });
      const Component = mod.default || mod[page.name];
      return Object.assign({}, page, { Component: Component });
    }).filter(function (page) {
      return typeof page.Component === "function";
    });

    const SITE_PAGES = pageComponents.map(function (page) {
      return {
        path: page.route,
        label: page.name === "Home" ? "Home" : page.name.replace(/([a-z])([A-Z])/g, "$1 $2"),
        Component: page.Component,
        cta: /contact|sign|book|start/i.test(page.name),
      };
    });
    const SITE_NAV = SITE_PAGES.map(function (page) {
      return { path: page.path, label: page.label, cta: page.cta };
    });

    const headerMod = runModule(payload.header, { cn: cn, site: site, Button: Button, SITE_NAV: SITE_NAV, SITE_PAGES: SITE_PAGES });
    const footerMod = runModule(payload.footer, { cn: cn, site: site, Button: Button, SITE_NAV: SITE_NAV, SITE_PAGES: SITE_PAGES });
    const SiteHeader = headerMod.SiteHeader || function () { return null; };
    const SiteFooter = footerMod.SiteFooter || function () { return null; };

    const appMod = runModule(payload.app, {
      cn: cn,
      site: site,
      Button: Button,
      SITE_NAV: SITE_NAV,
      SITE_PAGES: SITE_PAGES,
      SiteHeader: SiteHeader,
      SiteFooter: SiteFooter,
    });
    const App = appMod.default || function () {
      return React.createElement(
        "div",
        { className: "min-h-screen" },
        React.createElement(SiteHeader),
        React.createElement(
          "main",
          null,
          React.createElement(
            Routes,
            null,
            SITE_PAGES.map(function (page) {
              return React.createElement(Route, {
                key: page.path,
                path: page.path,
                element: React.createElement(page.Component),
              });
            })
          )
        ),
        React.createElement(SiteFooter)
      );
    };

    createRoot(document.getElementById("root")).render(
      React.createElement(MemoryRouter, { initialEntries: [payload.route || "/"] }, React.createElement(App))
    );
  } catch (error) {
    showPreviewError(error);
  }
})();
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
