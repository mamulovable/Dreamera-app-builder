// The files every generated app gets besides its screens. They run as they are
// in both the preview and the exported Expo app, except `theme/index.ts`, which
// the preview swaps for CSS variables.

import type { AppPlan, DataCollection, ProjectScreen } from "@/lib/agent-protocol"
import { componentFilePath, hasSharedShell, hasTabLayout, hasWebShell, isRunnable, screenRoute } from "@/lib/agent-protocol"
import type { AppBackend } from "@/lib/backend-protocol"
import { aiClientSource } from "@/lib/generated-app/ai-client"
import type { PreviewFile, PreviewProject } from "@/lib/preview-protocol"
import type { ThemePackage } from "@/lib/themes"
import { isWebsitePlatform, type ProjectPlatform } from "@/lib/projects"

/** Packages generated screens may import. The preview runtime provides each of them. */
export const ALLOWED_PACKAGES = [
  "react",
  "react-native",
  "expo-router",
  "@expo/vector-icons",
  "react-native-safe-area-context",
  "expo-status-bar",
  "expo-haptics",
  "expo-linear-gradient",
  "expo-image-picker",
  "expo-clipboard",
  "expo-location",
  "expo-notifications",
] as const

/** Project modules generated screens may import. */
export const ALLOWED_PROJECT_MODULES = [
  "@/theme",
  "@/lib/backend",
  "@/data/schema",
  "@/lib/layout",
  "@/lib/ai",
  "@/lib/external",
  "@/lib/powers",
  "@/lib/push",
  "@/lib/inbox",
] as const

/** Project modules shared components may import. Screens hand them their data, so they can't reach the backend. */
export const ALLOWED_COMPONENT_MODULES = ["@/theme", "@/data/schema", "@/lib/layout"] as const

/** Width, in points, where a website swaps the desktop header for a menu and stacks its sections. */
export const SITE_COMPACT_WIDTH = 840

const LAYOUT_FILE = `import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { useAuth } from "@/lib/backend";
import { registerPushNotifications } from "@/lib/push";
import { colors, statusBarStyle } from "@/theme";

export default function RootLayout() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    void registerPushNotifications({
      userId: user?.id != null ? String(user.id) : null,
      email: user?.email ?? null,
    });
  }, [loading, user?.id, user?.email]);

  return (
    <SafeAreaProvider>
      <StatusBar style={statusBarStyle} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
    </SafeAreaProvider>
  );
}
`

const LAYOUT_WITH_INBOX_FILE = `import { Ionicons } from "@expo/vector-icons";
import { router, Stack, usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/lib/backend";
import { listInbox } from "@/lib/inbox";
import { registerPushNotifications } from "@/lib/push";
import { colors, statusBarStyle } from "@/theme";

function InboxBell() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (loading) return;
    let active = true;
    const load = () => {
      void listInbox(user?.id ?? null).then((data) => {
        if (active) setUnread(data.unread);
      });
    };
    load();
    const timer = setInterval(load, 20_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loading, user?.id, pathname]);

  if (pathname === "/inbox") return null;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Notifications"
      onPress={() => router.push("/inbox")}
      style={[styles.bell, { top: Math.max(insets.top, 8) + 4 }]}
    >
      <Ionicons name="notifications-outline" size={22} color={colors.text} />
      {unread > 0 ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 9 ? "9+" : String(unread)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export default function RootLayout() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    void registerPushNotifications({
      userId: user?.id != null ? String(user.id) : null,
      email: user?.email ?? null,
    });
  }, [loading, user?.id, user?.email]);

  return (
    <SafeAreaProvider>
      <StatusBar style={statusBarStyle} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
      <InboxBell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  bell: {
    position: "absolute",
    right: 16,
    zIndex: 40,
    height: 40,
    width: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badge: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: {
    color: "#fff",
    fontSize: 10,
    fontWeight: "700",
  },
});
`

/** Shared top-level routes for the generated Tabs shell. */
function shellScreens(plan: AppPlan) {
  return plan.screens.flatMap((screen, position) =>
    screen.tab
      ? `      <Tabs.Screen
        name=${JSON.stringify(position === 0 ? "index" : screen.id)}
        options={{
          title: ${JSON.stringify(screen.tab.label)},
          tabBarIcon: ({ color, size }) => <Ionicons name=${JSON.stringify(screen.tab.icon)} size={size} color={color} />,
        }}
      />`
      : []
  )
}

/** The one tab bar of the app. Its tabs come from the plan, so no screen draws or changes for it. */
function tabLayoutFile(plan: AppPlan) {
  return `import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";

import { colors } from "@/theme";

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
      }}
    >
${shellScreens(plan).join("\n")}
    </Tabs>
  );
}
`
}

/** Pages that belong in the shared website header or sidebar. */
function shellLinks(plan: AppPlan) {
  return plan.screens.flatMap((screen, position) =>
    screen.tab
      ? `  { label: ${JSON.stringify(screen.tab.label)}, href: ${JSON.stringify(screenRoute(screen.id, position))}, icon: ${JSON.stringify(screen.tab.icon)} }`
      : []
  )
}

/**
 * Website chrome for the exported Expo app. Desktop-first sticky top nav or a
 * product sidebar (Lovable-style). A narrow window collapses links behind a
 * menu button. Pages use Slot — this is never a bottom tab bar.
 */
function webShellFile(plan: AppPlan, kind: "top" | "side") {
  const cta = websiteCta(plan)
  const ctaLiteral = cta ? `{ label: ${JSON.stringify(cta.label)}, href: ${JSON.stringify(cta.route)} }` : "null"
  return `import { Ionicons } from "@expo/vector-icons";
import { router, Slot, usePathname } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { colors } from "@/theme";

const BRAND = ${JSON.stringify(plan.appName)};
const LINKS = [
${shellLinks(plan).join(",\n")}
];
const CTA = ${ctaLiteral};

export default function SiteLayout() {
  const { width } = useWindowDimensions();
  const compact = width < ${SITE_COMPACT_WIDTH};
  const sidebar = ${kind === "side" ? "!compact" : "false"};
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const go = (href: string) => {
    setOpen(false);
    router.push(href as "/");
  };

  const brand = (
    <Pressable accessibilityRole="button" accessibilityLabel={BRAND} onPress={() => go("/")} style={styles.brand}>
      <View style={styles.mark}>
        <Text style={styles.markText}>{BRAND.charAt(0).toUpperCase()}</Text>
      </View>
      <Text numberOfLines={1} style={styles.brandName}>{BRAND}</Text>
    </Pressable>
  );

  const links = LINKS.map((link) => {
    const selected = pathname === link.href;
    return (
      <Pressable key={link.href} accessibilityRole="button" onPress={() => go(link.href)} style={[sidebar ? styles.sideLink : styles.link, selected && styles.linkSelected]}>
        {sidebar ? <Ionicons name={link.icon as never} size={18} color={selected ? colors.primary : colors.textMuted} /> : null}
        <Text numberOfLines={1} style={[styles.linkText, selected && { color: colors.text }]}>{link.label}</Text>
      </Pressable>
    );
  });

  const cta = CTA ? (
    <Pressable accessibilityRole="button" onPress={() => go(CTA.href)} style={({ pressed }) => [styles.cta, pressed && { opacity: 0.85 }]}>
      <Text style={styles.ctaText}>{CTA.label}</Text>
    </Pressable>
  ) : null;

  if (sidebar) {
    return (
      <View style={styles.row}>
        <View style={styles.sidebar}>
          {brand}
          <View style={styles.sideLinks}>{links}</View>
          {cta}
        </View>
        <View style={styles.content}>
          <Slot />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.frame}>
      <View style={[styles.header, compact && styles.headerCompact]}>
        {brand}
        {compact ? (
          <Pressable accessibilityRole="button" accessibilityLabel={open ? "Close menu" : "Open menu"} onPress={() => setOpen((value) => !value)} style={styles.menuButton}>
            <Ionicons name={open ? "close" : "menu"} size={22} color={colors.text} />
          </Pressable>
        ) : (
          <>
            <View style={styles.headerLinks}>{links}</View>
            <View style={styles.headerEnd}>{cta}</View>
          </>
        )}
      </View>
      <View style={styles.content}>
        <Slot />
      </View>
      {open && (
        <View style={styles.backdrop}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close menu" onPress={() => setOpen(false)} style={styles.backdropPress} />
          <View style={styles.sheet}>
            {links}
            {cta}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.background },
  row: { flex: 1, flexDirection: "row", backgroundColor: colors.background },
  content: { flex: 1 },
  header: {
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 24,
    minHeight: 76,
    paddingHorizontal: 40,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerCompact: { minHeight: 64, paddingHorizontal: 16, gap: 12 },
  headerLinks: { flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 8 },
  headerEnd: { minWidth: 140, flexDirection: "row", justifyContent: "flex-end" },
  brand: { flexDirection: "row", alignItems: "center", gap: 12, maxWidth: 320 },
  mark: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: colors.primary },
  markText: { fontSize: 17, fontWeight: "700", color: colors.onPrimary },
  brandName: { flexShrink: 1, fontSize: 20, fontWeight: "700", letterSpacing: -0.3, color: colors.text },
  link: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  sideLink: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  linkSelected: { backgroundColor: colors.primarySoft },
  linkText: { fontSize: 15, fontWeight: "600", color: colors.textMuted },
  cta: { minHeight: 44, paddingHorizontal: 20, borderRadius: 999, alignItems: "center", justifyContent: "center", backgroundColor: colors.primary },
  ctaText: { fontSize: 14, fontWeight: "700", color: colors.onPrimary },
  menuButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  sidebar: { width: 260, paddingTop: 24, paddingBottom: 24, paddingHorizontal: 14, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border, backgroundColor: colors.surface },
  sideLinks: { flex: 1, gap: 4, marginTop: 24 },
  backdrop: { position: "absolute", top: 64, left: 0, right: 0, bottom: 0, zIndex: 30 },
  backdropPress: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.overlay },
  sheet: { gap: 8, padding: 16, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
`
}

function shellLayoutFile(plan: AppPlan) {
  if (plan.navigation === "sidebar") return webShellFile(plan, "side")
  if (plan.navigation === "top-nav") return webShellFile(plan, "top")
  return tabLayoutFile(plan)
}

/** The header button on a website: sign-in when the site has accounts. */
function websiteCta(plan: AppPlan): { label: string; route: string } | null {
  const index = plan.screens.findIndex((screen) => screen.id === "sign-in")
  if (index < 0) return null
  return { label: "Get started", route: screenRoute(plan.screens[index].id, index) }
}

const THEME_INDEX_FILE = `import { activeThemeId, themes } from "./themes";

const theme = themes.find((t) => t.id === activeThemeId) ?? themes[0];

/** The app's colors. Screens use these tokens and never a color value of their own. */
export const colors = theme.colors;

export const statusBarStyle = theme.mode === "dark" ? "light" : "dark";
`

function themesFile(themePackage: ThemePackage) {
  return `// Switching theme only changes activeThemeId. No screen has to change.
export const activeThemeId = ${JSON.stringify(themePackage.activeThemeId)};

export const themes = ${JSON.stringify(themePackage.themes, null, 2)};
`
}

function schemaFile(collections: DataCollection[]) {
  const types = collections.map(
    (collection) =>
      `export type ${collection.typeName} = Document & {\n${collection.fields
        .map((field) => `  ${field.name}: ${field.type};`)
        .join("\n")}\n};`
  )
  return [`import type { Document } from "@/lib/backend";`, ...types].join("\n\n") + "\n"
}

function seedFile(collections: DataCollection[]) {
  const seed = Object.fromEntries(collections.map((c) => [c.name, c.items]))
  return `// The records a new install starts with on the local provider. On CloudHike, only shared collections get them.
export const seedData: Record<string, ({ id: string } & Record<string, unknown>)[]> = ${JSON.stringify(seed, null, 2)};
`
}

const BACKEND_TYPES_FILE = `// The contract between the app and its backend. Screens and hooks only know this,
// so moving from local storage to CloudHike doesn't change them.

export type Document = {
  id: string;
  createdAt?: string;
  updatedAt?: string;
};

export type NewDocument<T extends Document> = Omit<T, "id" | "createdAt" | "updatedAt">;

export interface Collection<T extends Document> {
  /** What's known right now without waiting, so screens can draw straight away. */
  peek(): T[];
  list(): Promise<T[]>;
  get(id: string): Promise<T | null>;
  insert(values: NewDocument<T>): Promise<T>;
  update(id: string, changes: Partial<NewDocument<T>>): Promise<T | null>;
  remove(id: string): Promise<void>;
  subscribe(listener: (items: T[]) => void): () => void;
}

export interface KeyValueStore {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export type StoredFile = { url: string; name: string };

export interface FileStorage {
  /** Takes a local file uri, such as one from the image picker. */
  upload(uri: string, name?: string): Promise<StoredFile>;
  remove(url: string): Promise<void>;
}

export type AuthUser = { id: string; email: string; name: string };

export interface Auth {
  getUser(): Promise<AuthUser | null>;
  signIn(email: string, password: string): Promise<AuthUser>;
  /** Name is optional; when omitted the email local-part is used. */
  signUp(email: string, password: string, name?: string): Promise<AuthUser>;
  signOut(): Promise<void>;
  subscribe(listener: (user: AuthUser | null) => void): () => void;
}

export interface Mailer {
  /** Emails the signed-in person, and nobody else. */
  sendToMe(subject: string, text: string): Promise<void>;
}

export interface BackendProvider {
  collection<T extends Document>(name: string): Collection<T>;
  keyValue: KeyValueStore;
  storage: FileStorage;
  auth: Auth;
  email: Mailer;
  /** Loads the collections on screen again, for changes made somewhere else. */
  refresh(): void;
}
`

function backendConfigFile(backend: AppBackend | null | undefined) {
  const config = backend
    ? {
        provider: "cloudhike",
        apiUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ""}${backend.apiPath}`,
        authUrl: backend.authUrl,
        authKey: backend.authKey,
      }
    : { provider: "local" }
  return `export type BackendConfig =
  | { provider: "local" }
  | { provider: "cloudhike"; apiUrl: string; authUrl: string | null; authKey: string | null };

// Connecting a CloudHike account only changes this file. None of these values are secret.
export const backendConfig: BackendConfig = ${JSON.stringify(config, null, 2)};
`
}

const BACKEND_LOCAL_FILE = `import AsyncStorage from "@react-native-async-storage/async-storage";

import { seedData } from "@/data/seed";

import type { Auth, AuthUser, BackendProvider, Collection, Document, FileStorage, KeyValueStore, NewDocument } from "./types";

const COLLECTION_PREFIX = "app:collection:";
const VALUE_PREFIX = "app:value:";
const USER_KEY = "app:auth:user";

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function createCollection<T extends Document>(name: string): Collection<T> {
  const key = COLLECTION_PREFIX + name;
  const listeners = new Set<(items: T[]) => void>();
  let items = (seedData[name] ?? []) as T[];
  let loaded = false;

  async function load() {
    if (!loaded) {
      const stored = await AsyncStorage.getItem(key);
      if (stored) items = JSON.parse(stored) as T[];
      loaded = true;
    }
    return items;
  }

  async function save(next: T[]) {
    items = next;
    loaded = true;
    await AsyncStorage.setItem(key, JSON.stringify(next));
    listeners.forEach((listener) => listener(next));
  }

  return {
    peek: () => items,
    list: load,
    async get(id) {
      return (await load()).find((item) => item.id === id) ?? null;
    },
    async insert(values: NewDocument<T>) {
      const now = new Date().toISOString();
      const item = { ...values, id: newId(), createdAt: now, updatedAt: now } as unknown as T;
      await save([item, ...(await load())]);
      return item;
    },
    async update(id, changes) {
      const current = await load();
      const existing = current.find((item) => item.id === id);
      if (!existing) return null;
      const updated = { ...existing, ...changes, updatedAt: new Date().toISOString() };
      await save(current.map((item) => (item.id === id ? updated : item)));
      return updated;
    },
    async remove(id) {
      await save((await load()).filter((item) => item.id !== id));
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const keyValue: KeyValueStore = {
  async get<T>(key: string) {
    const stored = await AsyncStorage.getItem(VALUE_PREFIX + key);
    return stored === null ? null : (JSON.parse(stored) as T);
  },
  async set(key, value) {
    await AsyncStorage.setItem(VALUE_PREFIX + key, JSON.stringify(value));
  },
  async remove(key) {
    await AsyncStorage.removeItem(VALUE_PREFIX + key);
  },
};

// Files stay where they are on the device, so the uri itself is the stored file.
const storage: FileStorage = {
  async upload(uri, name) {
    return { url: uri, name: name ?? uri.split("/").pop()?.slice(0, 80) ?? "file" };
  },
  async remove() {},
};

function createAuth(): Auth {
  const listeners = new Set<(user: AuthUser | null) => void>();

  async function setUser(user: AuthUser | null) {
    if (user) await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
    else await AsyncStorage.removeItem(USER_KEY);
    listeners.forEach((listener) => listener(user));
    return user;
  }

  // Local accounts are stand-ins: the device has nothing to check a password
  // against, so passwords are ignored and never stored.
  const account = (email: string, name?: string): AuthUser => ({
    id: email.trim().toLowerCase(),
    email: email.trim(),
    name: name?.trim() || email.split("@")[0],
  });

  return {
    async getUser() {
      const stored = await AsyncStorage.getItem(USER_KEY);
      return stored ? (JSON.parse(stored) as AuthUser) : null;
    },
    async signIn(email) {
      return (await setUser(account(email))) as AuthUser;
    },
    async signUp(email, _password, name) {
      return (await setUser(account(email, name))) as AuthUser;
    },
    async signOut() {
      await setUser(null);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function createLocalProvider(): BackendProvider {
  const collections = new Map<string, Collection<any>>();
  return {
    collection<T extends Document>(name: string) {
      if (!collections.has(name)) collections.set(name, createCollection<T>(name));
      return collections.get(name) as Collection<T>;
    },
    keyValue,
    storage,
    auth: createAuth(),
    email: {
      async sendToMe() {
        throw new Error("Sending email needs the CloudHike backend.");
      },
    },
    // Only this device changes local data, and it tells the screens itself.
    refresh() {},
  };
}
`

const BACKEND_CLOUDHIKE_FILE = `import AsyncStorage from "@react-native-async-storage/async-storage";

import type { Auth, AuthUser, BackendProvider, Collection, Document, FileStorage, KeyValueStore, Mailer, NewDocument } from "./types";

type CloudHikeConfig = { apiUrl: string; authUrl: string | null; authKey: string | null };

const DEVICE_KEY = "app:backend:device";
const TOKEN_KEY = "app:auth:token";
const USER_KEY = "app:auth:user";

export function createCloudHikeProvider(config: CloudHikeConfig): BackendProvider {
  const refreshers = new Set<() => void>();
  const onScreen = new Set<() => void>();
  const authListeners = new Set<(user: AuthUser | null) => void>();

  let deviceRequest: Promise<string> | null = null;
  function deviceId() {
    deviceRequest ??= (async () => {
      const stored = await AsyncStorage.getItem(DEVICE_KEY);
      if (stored) return stored;
      const response = await fetch(config.apiUrl + "/devices", { method: "POST" });
      if (!response.ok) throw new Error("Couldn't reach the app's backend.");
      const { deviceId: created } = await response.json();
      await AsyncStorage.setItem(DEVICE_KEY, created);
      return created as string;
    })().catch((error) => {
      deviceRequest = null;
      throw error;
    });
    return deviceRequest;
  }

  async function setSession(token: string | null, user: AuthUser | null) {
    if (token && user) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
      await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      await AsyncStorage.removeItem(TOKEN_KEY);
      await AsyncStorage.removeItem(USER_KEY);
    }
    authListeners.forEach((listener) => listener(user));
    // Records belong to whoever is signed in, so every list changes with them.
    refreshers.forEach((refresh) => refresh());
  }

  async function request<R>(path: string, init: { method?: string; body?: unknown } = {}): Promise<R> {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    const response = await fetch(config.apiUrl + path, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: "Bearer " + token } : { "x-device-id": await deviceId() }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (response.status === 401 && token) {
      await setSession(null, null);
      return request<R>(path, init);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.message ?? "Couldn't reach the app's backend.") as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    return data as R;
  }

  function createCollection<T extends Document>(name: string): Collection<T> {
    const path = "/collections/" + encodeURIComponent(name);
    const listeners = new Set<(items: T[]) => void>();
    let items: T[] = [];
    let latest = "[]";

    function show(next: T[]) {
      const text = JSON.stringify(next);
      if (text === latest) return;
      latest = text;
      items = next;
      listeners.forEach((listener) => listener(next));
    }

    async function load() {
      const data = await request<{ items: T[] }>(path);
      show(data.items);
      return items;
    }

    // Offline or asleep: screens keep what they have, and the next load catches up.
    const refresh = () => {
      load().catch(() => {});
    };
    refreshers.add(refresh);

    return {
      peek: () => items,
      list: () => load().catch(() => items),
      async get(id) {
        const known = items.find((item) => item.id === id);
        if (known) return known;
        return request<T>(path + "/" + encodeURIComponent(id)).catch(() => null);
      },
      async insert(values: NewDocument<T>) {
        const item = await request<T>(path, { method: "POST", body: values });
        show([item, ...items]);
        return item;
      },
      async update(id, changes) {
        const updated = await request<T>(path + "/" + encodeURIComponent(id), { method: "PATCH", body: changes }).catch((error) => {
          if (error.status === 404) return null;
          throw error;
        });
        if (updated) show(items.map((item) => (item.id === id ? updated : item)));
        return updated;
      },
      async remove(id) {
        await request(path + "/" + encodeURIComponent(id), { method: "DELETE" });
        show(items.filter((item) => item.id !== id));
      },
      subscribe(listener) {
        listeners.add(listener);
        onScreen.add(refresh);
        return () => {
          listeners.delete(listener);
          if (listeners.size === 0) onScreen.delete(refresh);
        };
      },
    };
  }

  const collections = new Map<string, Collection<any>>();

  const keyValue: KeyValueStore = {
    async get<V>(key: string) {
      const { value } = await request<{ value: V | null }>("/values/" + encodeURIComponent(key));
      return value;
    },
    async set(key, value) {
      await request("/values/" + encodeURIComponent(key), { method: "PUT", body: { value } });
    },
    async remove(key) {
      await request("/values/" + encodeURIComponent(key), { method: "DELETE" });
    },
  };

  const storage: FileStorage = {
    async upload(uri, name) {
      const file = await (await fetch(uri)).blob();
      const target = await request<{ uploadUrl: string; contentType: string; url: string; name: string }>("/files", {
        method: "POST",
        body: { name: name ?? uri.split("/").pop()?.slice(0, 80) ?? "file", contentType: file.type },
      });
      const uploaded = await fetch(target.uploadUrl, { method: "PUT", headers: { "content-type": target.contentType }, body: file });
      if (!uploaded.ok) throw new Error("Couldn't upload the file.");
      return { url: target.url, name: target.name };
    },
    async remove(url) {
      await request("/files", { method: "DELETE", body: { url } });
    },
  };

  async function authRequest(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
    if (!config.authUrl || !config.authKey) throw new Error("Sign-in isn't set up for this app yet.");
    const response = await fetch(config.authUrl + path, {
      method: init.method ?? "GET",
      headers: {
        "content-type": "application/json",
        "x-api-key": config.authKey,
        ...(init.token ? { authorization: "Bearer " + init.token } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.message ?? "Couldn't sign in. Please try again.");
    return data;
  }

  const toUser = (user: { id: string; email: string; name?: string }): AuthUser => ({
    id: user.id,
    email: user.email,
    name: user.name || user.email.split("@")[0],
  });

  const auth: Auth = {
    async getUser() {
      const stored = await AsyncStorage.getItem(USER_KEY);
      return stored ? (JSON.parse(stored) as AuthUser) : null;
    },
    async signIn(email, password) {
      const trimmedEmail = String(email ?? "").trim();
      const { token, user } = await authRequest("/sign-in/email", { method: "POST", body: { email: trimmedEmail, password } });
      await setSession(token, toUser(user));
      return toUser(user);
    },
    async signUp(email, password, name) {
      // Screens often omit name (email + password only). CloudHike still needs a
      // non-empty name, so fall back to the email local-part like local auth does.
      const trimmedEmail = String(email ?? "").trim();
      const trimmedName = String(name ?? "").trim() || trimmedEmail.split("@")[0] || "User";
      const { token, user } = await authRequest("/sign-up/email", {
        method: "POST",
        body: { name: trimmedName, email: trimmedEmail, password },
      });
      await setSession(token, toUser(user));
      return toUser(user);
    },
    async signOut() {
      const token = await AsyncStorage.getItem(TOKEN_KEY);
      if (token) await authRequest("/sign-out", { method: "POST", body: {}, token }).catch(() => {});
      await setSession(null, null);
    },
    subscribe(listener) {
      authListeners.add(listener);
      return () => {
        authListeners.delete(listener);
      };
    },
  };

  const email: Mailer = {
    async sendToMe(subject, text) {
      await request("/email", { method: "POST", body: { subject, text } });
    },
  };

  return {
    collection<T extends Document>(name: string) {
      if (!collections.has(name)) collections.set(name, createCollection<T>(name));
      return collections.get(name) as Collection<T>;
    },
    keyValue,
    storage,
    auth,
    email,
    refresh() {
      onScreen.forEach((refresh) => refresh());
    },
  };
}
`

const BACKEND_PROVIDER_FILE = `import { createCloudHikeProvider } from "./cloudhike";
import { backendConfig } from "./config";
import { createLocalProvider } from "./local";

export const backend =
  backendConfig.provider === "cloudhike" ? createCloudHikeProvider(backendConfig) : createLocalProvider();
`

const BACKEND_HOOKS_FILE = `import { useCallback, useEffect, useState } from "react";

import { backend } from "./provider";
import type { AuthUser, Document, NewDocument } from "./types";

/** A live list of a collection's records, with functions to change them. */
export function useCollection<T extends Document>(name: string) {
  const collection = backend.collection<T>(name);
  const [items, setItems] = useState<T[]>(() => collection.peek());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    collection.list().then((loaded) => {
      if (!active) return;
      setItems(loaded);
      setLoading(false);
    });
    const unsubscribe = collection.subscribe(setItems);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [collection]);

  const add = useCallback((values: NewDocument<T>) => collection.insert(values), [collection]);
  const update = useCallback((id: string, changes: Partial<NewDocument<T>>) => collection.update(id, changes), [collection]);
  const remove = useCallback((id: string) => collection.remove(id), [collection]);

  return { items, loading, add, update, remove };
}

/** A single saved value such as a setting, used like useState. */
export function useStoredValue<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(initialValue);

  useEffect(() => {
    let active = true;
    backend.keyValue
      .get<T>(key)
      .then((stored) => {
        if (active && stored !== null) setValue(stored);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [key]);

  const save = useCallback(
    (next: T) => {
      setValue(next);
      return backend.keyValue.set(key, next);
    },
    [key]
  );

  return [value, save] as const;
}

// Undefined until the session has been read. Screens often redirect on \`user\` as soon as
// they open, so one opening later must not see a signed-in person as signed out for a moment.
let knownUser: AuthUser | null | undefined;
backend.auth.subscribe((user) => {
  knownUser = user;
});

/** The signed-in person, with functions to sign in and out. */
export function useAuth() {
  const [user, setUser] = useState<AuthUser | null>(knownUser ?? null);
  const [loading, setLoading] = useState(knownUser === undefined);

  useEffect(() => {
    let active = true;
    backend.auth.getUser().then((current) => {
      knownUser = current;
      if (!active) return;
      setUser(current);
      setLoading(false);
    });
    const unsubscribe = backend.auth.subscribe(setUser);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return {
    user,
    loading,
    signIn: backend.auth.signIn,
    signUp: backend.auth.signUp,
    signOut: backend.auth.signOut,
  };
}

/** Saves a local file, such as a picked photo, and returns its url. */
export function uploadFile(uri: string, name?: string) {
  return backend.storage.upload(uri, name);
}

/** Emails the signed-in person. Only works on the CloudHike backend, with email deployed. */
export function sendEmailToMe(subject: string, text: string) {
  return backend.email.sendToMe(subject, text);
}
`

const SITE_LAYOUT_FILE = `import { useWindowDimensions } from "react-native";

/** Width where a desktop-first website stacks into a phone layout. */
export const SITE_COMPACT_WIDTH = ${SITE_COMPACT_WIDTH};

/** Desktop-first sizes for Lovable-style pages; compact is the stacked fallback. */
export function useSiteLayout() {
  const { width, height } = useWindowDimensions();
  const compact = width < SITE_COMPACT_WIDTH;
  return {
    width,
    height,
    compact,
    pagePadding: compact ? 20 : 72,
    sectionGap: compact ? 64 : 112,
    heroSize: compact ? 40 : 76,
    titleSize: compact ? 32 : 52,
    columns: compact ? 1 : width < 1100 ? 2 : 3,
  };
}
`

const BACKEND_INDEX_FILE = `export { backend } from "./provider";
export { sendEmailToMe, uploadFile, useAuth, useCollection, useStoredValue } from "./hooks";
export type * from "./types";
`

/** Whether this app may call Dreamera AI. Public previews pass enabled: false so they can't spend credits. */
export type GeneratedAi = { projectId: string; enabled: boolean }

function aiRuntimeConfig(ai: GeneratedAi | null | undefined) {
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  const enabled = Boolean(ai?.enabled && ai.projectId && origin)
  return { enabled, apiUrl: enabled && ai ? `${origin}/api/apps/${ai.projectId}/ai` : "" }
}

/** Dreamera Powers runtime — Resend, Paystack, Supabase public config. Secrets stay on the server. */
function powersClientSource(projectId: string | null | undefined) {
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  const base = projectId && origin ? `${origin}/api/apps/${projectId}/powers` : ""
  return `const powersConfig = ${JSON.stringify({ base })} as { base: string };

async function powerFetch(path: string, init?: RequestInit) {
  if (!powersConfig.base) throw new Error("Powers aren't set up for this app yet.");
  const response = await fetch(powersConfig.base + path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await response.json().catch(() => null);
  const message = data && typeof data.message === "string" ? data.message : "";
  if (!response.ok) throw new Error(message || "Power request failed. Try again.");
  return data;
}

/** Public Supabase URL + anon key after Supabase Power is connected. */
export async function getSupabaseConfig() {
  const data = await powerFetch("/supabase");
  return {
    projectUrl: String(data.projectUrl ?? ""),
    anonKey: String(data.anonKey ?? ""),
    projectRef: data.projectRef ? String(data.projectRef) : null,
  };
}

export type ExternalAuth =
  | { type: "bearer" }
  | { type: "header"; name: "authorization" | "x-api-key" | "api-key" | "xi-api-key" }
  | { type: "query"; name: string };

export type ExternalRequest = {
  /** Supabase Edge Function secret name, e.g. OPENWEATHER_API_KEY */
  secretName: string;
  url: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  auth?: ExternalAuth;
};

/**
 * Calls a third-party HTTPS API through the Dreamera Edge Function on the
 * connected Supabase project. Secrets live in Supabase — never in screen code.
 */
export async function callExternalApi(request: ExternalRequest) {
  const { projectUrl, anonKey } = await getSupabaseConfig();
  if (!projectUrl || !anonKey) {
    throw new Error("Connect Supabase Power first, then add the API secret under Powers → Supabase.");
  }
  const response = await fetch(projectUrl.replace(/\\/$/, "") + "/functions/v1/dreamera-external", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + anonKey,
      apikey: anonKey,
    },
    body: JSON.stringify(request),
  });
  const data = await response.json().catch(() => null);
  const message = data && typeof data.message === "string" ? data.message : "";
  if (!response.ok) throw new Error(message || "External API call failed. Try again.");
  return data as { ok: boolean; status: number; contentType?: string; data: unknown };
}

export type OpenRouterImageOptions = {
  prompt: string;
  model: string;
  secretName?: string;
  aspectRatio?: string;
  resolution?: "1K" | "2K";
};

/** OpenRouter image models via Supabase secrets + dreamera-external. */
export async function generateOpenRouterImage(options: OpenRouterImageOptions) {
  const prompt = typeof options.prompt === "string" ? options.prompt.trim() : "";
  const model = typeof options.model === "string" ? options.model.trim() : "";
  if (!prompt) throw new Error("Write a prompt for the image first.");
  if (!model) throw new Error("Pick an OpenRouter image model.");

  const result = await callExternalApi({
    secretName: options.secretName || "OPENROUTER_API_KEY",
    url: "https://openrouter.ai/api/v1/images",
    method: "POST",
    auth: { type: "bearer" },
    headers: { "HTTP-Referer": "https://dreamera.app", "X-Title": "Dreamera App" },
    body: {
      model,
      prompt,
      response_format: "url",
      ...(options.aspectRatio ? { aspect_ratio: options.aspectRatio } : { aspect_ratio: "1:1" }),
      ...(options.resolution ? { resolution: options.resolution } : {}),
    },
  });

  if (!result.ok) {
    throw new Error("OpenRouter couldn't create that image. Try again.");
  }
  const payload = result.data as { data?: Array<{ url?: string; b64_json?: string }> } | null;
  const first = payload?.data?.[0];
  if (first?.url) return first.url;
  if (first?.b64_json) return "data:image/png;base64," + first.b64_json;
  throw new Error("OpenRouter didn't return an image URL.");
}

/** Send transactional email through Resend Power. */
export async function sendPowerEmail(input: {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  from?: string;
}) {
  return powerFetch("/resend", { method: "POST", body: JSON.stringify(input) }) as Promise<{ ok: boolean; id: string | null }>;
}

/** Send transactional email through Brevo Power (verified sender; domain DNS optional to start). */
export async function sendBrevoEmail(input: {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  from?: string;
  fromName?: string;
}) {
  return powerFetch("/brevo", { method: "POST", body: JSON.stringify(input) }) as Promise<{ ok: boolean; id: string | null }>;
}

/** Start a Paystack checkout. Amount is in the smallest currency unit. */
export async function initializePaystackPayment(input: {
  email: string;
  amount: number;
  currency?: string;
  reference?: string;
  callbackUrl?: string;
  metadata?: Record<string, unknown>;
}) {
  return powerFetch("/paystack", {
    method: "POST",
    body: JSON.stringify({ action: "initialize", ...input }),
  }) as Promise<{
    ok: boolean;
    authorizationUrl: string;
    accessCode: string | null;
    reference: string | null;
    publicKey: string;
  }>;
}

/** Verify a Paystack payment by reference. */
export async function verifyPaystackPayment(reference: string) {
  return powerFetch("/paystack", {
    method: "POST",
    body: JSON.stringify({ action: "verify", reference }),
  }) as Promise<{
    ok: boolean;
    status: string;
    amount: number | null;
    currency: string | null;
    reference: string;
    paidAt: string | null;
    customerEmail: string | null;
  }>;
}
`
}

/** Re-exports for screens that still import from @/lib/external. All calls go through Supabase. */
function externalClientSource(_projectId: string | null | undefined) {
  return `export {
  callExternalApi,
  generateOpenRouterImage,
  type ExternalAuth,
  type ExternalRequest,
  type OpenRouterImageOptions,
} from "@/lib/powers";
`
}

/** Registers the device for Dreamera Ops push (Expo). No-ops on web / denied permission / preview. */
function pushClientSource(projectId: string | null | undefined) {
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  const registerUrl = projectId && origin ? `${origin}/api/apps/${projectId}/push/register` : ""
  return `import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";

const registerUrl = ${JSON.stringify(registerUrl)};

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Ask for notification permission (OS dialog), then save the Expo push token with Dreamera.
 * Safe to call often — returns quietly when web, denied, or preview.
 */
export async function registerPushNotifications(input?: {
  userId?: string | null;
  email?: string | null;
}) {
  if (!registerUrl) return { ok: false as const, reason: "unavailable" as const };
  if (Platform.OS === "web") return { ok: false as const, reason: "web" as const };

  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status !== "granted") {
    const asked = await Notifications.requestPermissionsAsync();
    status = asked.status;
  }
  if (status !== "granted") return { ok: false as const, reason: "denied" as const };

  const projectId =
    Constants.easConfig?.projectId ??
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

  const push = await Notifications.getExpoPushTokenAsync(
    projectId ? { projectId } : undefined
  ).catch(() => null);
  const token = push?.data?.trim() ?? "";
  if (!token || token === "preview-token") {
    return { ok: false as const, reason: "no-token" as const };
  }

  const response = await fetch(registerUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      token,
      userId: input?.userId ?? null,
      email: input?.email ?? null,
      platform: Platform.OS,
    }),
  }).catch(() => null);
  if (!response?.ok) return { ok: false as const, reason: "register-failed" as const };
  return { ok: true as const, token };
}
`
}

/** In-app inbox from Dreamera Ops (bell in root layout). */
function inboxClientSource(projectId: string | null | undefined) {
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  const base = projectId && origin ? `${origin}/api/apps/${projectId}/inbox` : ""
  return `export type InboxMessage = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
};

const inboxUrl = ${JSON.stringify(base)};

export async function listInbox(userId?: string | null) {
  if (!inboxUrl) return { messages: [] as InboxMessage[], unread: 0 };
  const query = userId ? "?userId=" + encodeURIComponent(userId) : "";
  const response = await fetch(inboxUrl + query).catch(() => null);
  const data = await response?.json().catch(() => null);
  const messages = Array.isArray(data?.messages) ? (data.messages as InboxMessage[]) : [];
  const unread = typeof data?.unread === "number" ? data.unread : messages.filter((row) => !row.read).length;
  return { messages, unread };
}

export async function markInboxRead(messageId: string, userId: string) {
  if (!inboxUrl) return { ok: false as const };
  const response = await fetch(inboxUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ messageId, userId }),
  }).catch(() => null);
  if (!response?.ok) return { ok: false as const };
  return { ok: true as const };
}
`
}

const INBOX_SCREEN_FILE = `import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/lib/backend";
import { listInbox, markInboxRead, type InboxMessage } from "@/lib/inbox";
import { colors } from "@/theme";

export default function InboxScreen() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const data = await listInbox(user?.id ?? null);
    setMessages(data.messages);
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function open(message: InboxMessage) {
    if (user?.id && !message.read) {
      await markInboxRead(message.id, user.id);
      setMessages((current) => current.map((row) => (row.id === message.id ? { ...row, read: true } : row)));
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
        <Text style={styles.title}>Notifications</Text>
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {loading ? (
          <Text style={styles.muted}>Loading…</Text>
        ) : messages.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="notifications-outline" size={36} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No notifications yet</Text>
            <Text style={styles.muted}>Updates from the app owner show up here.</Text>
          </View>
        ) : (
          messages.map((message) => (
            <Pressable key={message.id} onPress={() => void open(message)} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.cardTitle}>{message.title}</Text>
                {!message.read ? <View style={styles.dot} /> : null}
              </View>
              <Text style={styles.cardBody}>{message.body}</Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingBottom: 8 },
  back: { height: 40, width: 40, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 20, fontWeight: "700", color: colors.text },
  list: { padding: 16, gap: 12, paddingBottom: 40 },
  muted: { color: colors.textMuted, fontSize: 14, textAlign: "center" },
  empty: { alignItems: "center", gap: 8, paddingTop: 48 },
  emptyTitle: { fontSize: 16, fontWeight: "600", color: colors.text },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cardTitle: { flex: 1, fontSize: 16, fontWeight: "600", color: colors.text },
  cardBody: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
});
`

/** The shared files for a plan. Plans built before themes existed have none of the themed ones. */
export function generatedAppFiles(plan: AppPlan | null, ai?: GeneratedAi | null): PreviewFile[] {
  if (plan?.site?.kind === "vite" && plan.site.files) {
    return Object.entries(plan.site.files).map(([path, code]) => ({ path, code }))
  }
  if (plan?.site?.css && plan.site.js) {
    return [
      { path: "styles.css", code: plan.site.css },
      { path: "site.js", code: plan.site.js },
    ]
  }
  if (!plan?.themePackage || !plan.collections) return []
  return [
    { path: "app/_layout.tsx", code: plan.inboxEnabled ? LAYOUT_WITH_INBOX_FILE : LAYOUT_FILE },
    ...(hasSharedShell(plan) ? [{ path: "app/(tabs)/_layout.tsx", code: shellLayoutFile(plan) }] : []),
    { path: "theme/index.ts", code: THEME_INDEX_FILE },
    { path: "theme/themes.ts", code: themesFile(plan.themePackage) },
    { path: "data/schema.ts", code: schemaFile(plan.collections) },
    { path: "data/seed.ts", code: seedFile(plan.collections) },
    { path: "lib/layout.ts", code: SITE_LAYOUT_FILE },
    { path: "lib/backend/index.ts", code: BACKEND_INDEX_FILE },
    { path: "lib/backend/types.ts", code: BACKEND_TYPES_FILE },
    { path: "lib/backend/config.ts", code: backendConfigFile(plan.backend) },
    { path: "lib/backend/provider.ts", code: BACKEND_PROVIDER_FILE },
    { path: "lib/backend/hooks.ts", code: BACKEND_HOOKS_FILE },
    { path: "lib/backend/local.ts", code: BACKEND_LOCAL_FILE },
    { path: "lib/backend/cloudhike.ts", code: BACKEND_CLOUDHIKE_FILE },
    { path: "lib/ai.ts", code: aiClientSource(aiRuntimeConfig(ai)) },
    { path: "lib/external.ts", code: externalClientSource(ai?.projectId) },
    { path: "lib/powers.ts", code: powersClientSource(ai?.projectId) },
    { path: "lib/push.ts", code: pushClientSource(ai?.projectId) },
    ...(plan.inboxEnabled
      ? [
          { path: "lib/inbox.ts", code: inboxClientSource(ai?.projectId) },
          { path: "app/inbox.tsx", code: INBOX_SCREEN_FILE },
        ]
      : []),
    ...(plan.components ?? []).map((component) => ({ path: componentFilePath(component.name), code: component.code })),
  ]
}

/** What the preview runtime needs to run the app as built so far. */
export function previewProject(
  plan: AppPlan | null,
  screens: ProjectScreen[],
  platform?: ProjectPlatform,
  ai?: GeneratedAi | null
): PreviewProject {
  const shell =
    plan && hasWebShell(plan)
      ? plan.navigation === "sidebar"
        ? "sidebar"
        : "top-nav"
      : plan && hasTabLayout(plan)
        ? "tabs"
        : null
  const isWeb =
    (platform !== undefined && isWebsitePlatform(platform)) ||
    plan?.navigation === "top-nav" ||
    plan?.navigation === "sidebar"
  const vite = plan?.site?.kind === "vite" && plan.site.files
  const shared = generatedAppFiles(plan, ai)
  const pageFiles = screens.filter(isRunnable).map((s) => ({ path: s.filePath, code: s.code! }))
  // Vite pages already live in plan.site.files after each build step; prefer screen code when both exist.
  const files = vite
    ? [
        ...shared.filter((file) => !pageFiles.some((page) => page.path === file.path)),
        ...pageFiles,
      ]
    : [...shared, ...pageFiles]
  return {
    files,
    screens: screens.map((s) => ({
      route: screenRoute(s.slug, s.position),
      name: s.name,
      status: isRunnable(s) ? "done" : s.status,
      filePath: s.filePath,
      tab: plan?.screens.find((planned) => planned.id === s.slug)?.tab ?? null,
    })),
    shell: vite ? null : shell,
    frame: isWeb ? "browser" : "phone",
    brand: isWeb && plan ? { name: plan.appName, cta: websiteCta(plan) } : null,
  }
}
