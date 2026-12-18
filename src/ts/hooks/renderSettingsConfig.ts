import type { SettingConfig } from "@client/_types.mjs";
import { Listener } from "./index.ts";
import { Settings } from "../settings.ts";

interface SettingsConfigApp {
    tabGroups?: Record<string, string>;
    changeTab?: (tab: string, group: string, options?: { updatePosition?: boolean }) => void;
}

interface CategoryInfo {
    id: string;
    label: string;
}

const CATEGORY_ORDER: Record<string, number> = {
    core: 0,
    system: 1,
};

const RenderSettingsConfig: Listener = {
    listen(): void {
        Hooks.on("renderSettingsConfig", (config: SettingsConfigApp, html: HTMLElement) => {
            const moduleSettings = new Settings();

            for (const [key, menu] of game.settings.menus.entries()) {
                // NOTE: This is a hack to get the menu type since it is wrong in pf2e
                const m = menu as unknown as {
                    namespace: string;
                    restricted: boolean;
                };

                const formGroup = findFormGroup(html, m.namespace, `button[data-key="${key}"]`);

                addScopeIcon(formGroup?.querySelector("label"), m.restricted);
            }

            for (const [key, setting] of game.settings.settings.entries()) {
                if (!setting.config) continue;

                const formGroup = findFormGroup(html, setting.namespace, `[name="${key}"]`);
                if (!formGroup) continue;

                addScopeIcon(formGroup.querySelector("label"), setting.scope === "world");

                if (moduleSettings.showNonDefaultIndicator) {
                    const settingValue = game.settings.get(setting.namespace, setting.key);

                    toggleChangedIndicator({
                        formGroup,
                        original: resolveDefault(setting.default),
                        value: normalizeValue(settingValue),
                        choices: setting.choices,
                    });
                }
            }

            if (moduleSettings.showHiddenSettings) {
                renderHiddenSettings(config, html, moduleSettings.showNonDefaultIndicator);
            }

            ensureActiveTab(config, html);
        });
    },
};

function findFormGroup(html: HTMLElement, namespace: string, selector: string): HTMLElement | null {
    const categoryId = categorizeNamespace(namespace).id;
    return (
        html
            .querySelector(`.categories section[data-category="${categoryId}"] ${selector}`)
            ?.closest<HTMLElement>(".form-group") ?? null
    );
}

function categorizeNamespace(namespace: string): CategoryInfo {
    if (namespace === "core") {
        return { id: "core", label: game.i18n.localize("PACKAGECONFIG.TABS.core") };
    }
    if (namespace === game.system.id) {
        return { id: "system", label: game.system.title };
    }
    const module = game.modules.get(namespace);
    if (module) {
        return { id: module.id, label: module.title };
    }
    return { id: "unmapped", label: game.i18n.localize("PACKAGECONFIG.TABS.unmapped") };
}

function renderHiddenSettings(config: SettingsConfigApp, html: HTMLElement, showNonDefaultIndicator: boolean): void {
    const grouped = new Map<string, { category: CategoryInfo; entries: [string, SettingConfig][] }>();

    for (const [key, setting] of game.settings.settings.entries()) {
        if (setting.config) continue;
        if (!canViewHiddenSetting(key, setting)) continue;

        const category = categorizeNamespace(setting.namespace);
        let group = grouped.get(category.id);
        if (!group) {
            group = { category, entries: [] };
            grouped.set(category.id, group);
        }
        group.entries.push([key, setting]);
    }

    for (const { category, entries } of grouped.values()) {
        const section = getOrCreateCategorySection(config, html, category);
        if (!section) continue;

        const heading = document.createElement("h3");
        heading.className = "obvious-settings-hidden-heading";
        heading.textContent = game.i18n.localize("ObviousSettings.HiddenSettings");
        section.append(heading);

        for (const [key, setting] of entries) {
            const formGroup = createHiddenSettingFormGroup(key, setting, showNonDefaultIndicator);
            section.append(formGroup);
        }

        updateTabCount(html, category.id, section);
    }
}

function canViewHiddenSetting(key: string, setting: SettingConfig): boolean {
    const baseSetting = foundry.documents.BaseSetting as unknown as {
        _ALLOWED_ASSISTANT_KEYS?: string[];
        _GAMEMASTER_ONLY_KEYS?: string[];
    };
    const allowedAssistantKeys = baseSetting._ALLOWED_ASSISTANT_KEYS ?? [];
    const gmOnlyKeys = baseSetting._GAMEMASTER_ONLY_KEYS ?? [];

    const isWorldRestricted = setting.scope === "world";
    const canConfigure = game.user.can("SETTINGS_MODIFY");
    if (isWorldRestricted && !canConfigure && !(game.user.isGM && allowedAssistantKeys.includes(key))) {
        return false;
    }
    if (gmOnlyKeys.includes(key) && !game.user.hasRole("GAMEMASTER")) {
        return false;
    }
    return true;
}

function getOrCreateCategorySection(
    config: SettingsConfigApp,
    html: HTMLElement,
    category: CategoryInfo,
): HTMLElement | null {
    const existing = html.querySelector<HTMLElement>(`.categories section[data-category="${category.id}"]`);
    if (existing) return existing;

    const categoriesContainer = html.querySelector(".categories");
    const tabsNav = html.querySelector("aside nav.tabs");
    if (!categoriesContainer || !tabsNav) return null;

    const isActive = config.tabGroups?.categories === category.id;

    const section = document.createElement("section");
    section.className = isActive ? "tab scrollable active" : "tab scrollable";
    section.dataset.group = "categories";
    section.dataset.tab = category.id;
    section.dataset.category = category.id;
    categoriesContainer.append(section);

    const button = document.createElement("button");
    button.type = "button";
    button.dataset.action = "tab";
    button.dataset.group = "categories";
    button.dataset.tab = category.id;
    button.className = isActive ? "plain active" : "plain";
    if (isActive) {
        button.ariaPressed = "true";
    }

    const labelSpan = document.createElement("span");
    labelSpan.textContent = category.label;
    const countSpan = document.createElement("span");
    countSpan.className = "count";
    countSpan.dataset.count = "";
    countSpan.textContent = "[0]";
    button.append(labelSpan, countSpan);

    insertTabButtonSorted(tabsNav, button, category);
    return section;
}

function insertTabButtonSorted(tabsNav: Element, button: HTMLButtonElement, category: CategoryInfo): void {
    const existingButtons = Array.from(tabsNav.querySelectorAll<HTMLButtonElement>('button[data-action="tab"]'));
    const insertBefore = existingButtons.find((existing) => {
        const existingId = existing.dataset.tab ?? "";
        const existingLabel = existing.querySelector(":scope > span:not([data-count])")?.textContent ?? "";
        return compareCategories(category, { id: existingId, label: existingLabel }) < 0;
    });

    if (insertBefore) {
        tabsNav.insertBefore(button, insertBefore);
    } else {
        tabsNav.append(button);
    }
}

function compareCategories(a: CategoryInfo, b: CategoryInfo): number {
    const orderA = CATEGORY_ORDER[a.id] ?? 2;
    const orderB = CATEGORY_ORDER[b.id] ?? 2;
    return orderA - orderB || a.label.localeCompare(b.label, game.i18n.lang);
}

function updateTabCount(html: HTMLElement, categoryId: string, section: HTMLElement): void {
    const countEl = html.querySelector(`button[data-tab="${categoryId}"] > span[data-count]`);
    if (!countEl) return;
    const total = section.querySelectorAll(".form-group:not([data-bulk-actions])").length;
    countEl.textContent = `[${total}]`;
}

function ensureActiveTab(config: SettingsConfigApp, html: HTMLElement): void {
    if (html.querySelector(".categories section.tab.active")) return;
    const firstTab = html.querySelector<HTMLButtonElement>('aside nav.tabs button[data-action="tab"]');
    const tabId = firstTab?.dataset.tab;
    if (tabId) {
        config.changeTab?.(tabId, "categories", { updatePosition: false });
    }
}

function createHiddenSettingFormGroup(
    key: string,
    setting: SettingConfig,
    showNonDefaultIndicator: boolean,
): HTMLElement {
    const formGroup = document.createElement("div");
    formGroup.className = "form-group obvious-settings-hidden";
    formGroup.dataset.settingKey = key;

    const label = document.createElement("label");
    label.textContent = setting.name ? game.i18n.localize(setting.name) : setting.key;
    addHiddenIcon(label);
    addScopeIcon(label, setting.scope === "world");

    const rawValue = game.settings.get(setting.namespace, setting.key);
    const normalizedValue = normalizeValue(rawValue);

    const fields = document.createElement("div");
    fields.className = "form-fields";
    fields.append(createReadOnlyField(setting, normalizedValue));

    const hint = document.createElement("p");
    hint.className = "hint";

    const keyCode = document.createElement("code");
    keyCode.className = "obvious-settings-key";
    keyCode.dataset.searchable = "";
    keyCode.textContent = key;
    hint.append(keyCode);

    if (setting.hint) {
        const hintText = document.createElement("span");
        hintText.className = "obvious-settings-hint-text";
        hintText.textContent = game.i18n.localize(setting.hint);
        hint.append(hintText);
    }

    formGroup.append(label, fields, hint);

    if (showNonDefaultIndicator) {
        toggleChangedIndicator({
            formGroup,
            original: resolveDefault(setting.default),
            value: normalizedValue,
            choices: setting.choices,
        });
    }

    return formGroup;
}

function createReadOnlyField(setting: SettingConfig, value: unknown): HTMLElement {
    if (setting.type === Boolean || typeof value === "boolean") {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = Boolean(value);
        checkbox.disabled = true;
        return checkbox;
    }

    if (value !== null && typeof value === "object") {
        return createComplexValueElement(value);
    }

    const input = document.createElement("input");
    input.type = "text";
    input.disabled = true;

    if (value === null) {
        input.placeholder = "null";
    } else if (value === undefined) {
        input.placeholder = "undefined";
    } else {
        const choiceValue = setting.choices?.[String(value)];
        input.value = choiceValue ? game.i18n.localize(String(choiceValue)) : String(value);
    }

    return input;
}

function createComplexValueElement(value: object): HTMLElement {
    const details = document.createElement("details");
    details.className = "obvious-settings-json";

    const summary = document.createElement("summary");
    summary.textContent = summarizeComplexValue(value);

    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = safeStringify(value);
    pre.append(code);

    details.append(summary, pre);
    return details;
}

function summarizeComplexValue(value: object): string {
    if (Array.isArray(value)) {
        if (value.length === 0) return "[]";
        return `[ ${value.length} ${value.length === 1 ? "item" : "items"} ]`;
    }
    const keys = Object.keys(value);
    if (keys.length === 0) return "{}";
    return `{ ${keys.length} ${keys.length === 1 ? "key" : "keys"} }`;
}

function safeStringify(value: unknown): string {
    try {
        return JSON.stringify(
            value,
            (_key, nested) => {
                if (nested instanceof foundry.abstract.DataModel) return nested.toObject();
                if (nested instanceof Set) return [...nested];
                if (nested instanceof Map) return Object.fromEntries(nested);
                return nested;
            },
            2,
        );
    } catch {
        return String(value);
    }
}

function normalizeValue(value: unknown): unknown {
    if (value instanceof foundry.abstract.DataModel) {
        return value.toObject();
    }
    if (value instanceof Set) {
        return [...value];
    }
    if (value instanceof Map) {
        return Object.fromEntries(value);
    }
    return value;
}

function resolveDefault(defaultValue: unknown): unknown {
    if (typeof defaultValue === "function") {
        return defaultValue();
    }
    return defaultValue;
}

function toggleChangedIndicator({
    formGroup,
    original,
    value,
    choices,
}: {
    formGroup: HTMLElement;
    original: any;
    value: any;
    choices?: Record<string, unknown>;
}) {
    const hasNoDefault = original === null || original === undefined;
    if (hasNoDefault) return;

    const isObject = typeof original === "object";
    // eslint-disable-next-line eqeqeq
    const isChanged = isObject ? !foundry.utils.equals(original, value) : original != value;
    formGroup.classList.toggle("obvious-settings-modified", isChanged);
    if (!isChanged || isObject) return;

    const originalChoice = choices?.[original];
    const shown = foundry.utils.escapeHTML(
        originalChoice ? game.i18n.localize(originalChoice as string) : String(original),
    );
    let hint = formGroup.querySelector("p.hint");
    if (!hint) {
        hint = document.createElement("p");
        hint.className = "hint";
        formGroup.append(hint);
    }
    hint.insertAdjacentHTML("beforeend", `<p><b>${game.i18n.localize("ObviousSettings.Default")}</b>: ${shown}</p>`);
}

function addScopeIcon(label: Element | null | undefined, isWorld: boolean): void {
    label?.insertAdjacentHTML("afterbegin", `<i class="fas fa-${isWorld ? "globe" : "user"}"></i> `);
}

function addHiddenIcon(label: Element): void {
    const tooltip = foundry.utils.escapeHTML(game.i18n.localize("ObviousSettings.HiddenSettingTooltip"));
    label.insertAdjacentHTML(
        "afterbegin",
        `<i class="fas fa-eye-slash obvious-settings-hidden-icon" data-tooltip="${tooltip}"></i> `,
    );
}

export { RenderSettingsConfig };
