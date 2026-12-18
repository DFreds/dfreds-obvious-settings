import { MODULE_ID } from "./constants.ts";

class Settings {
    // Settings keys
    SHOW_NON_DEFAULT_INDICATOR = "showNonDefaultIndicator";
    SHOW_HIDDEN_SETTINGS = "showHiddenSettings";

    register(): void {
        game.settings.register(MODULE_ID, this.SHOW_NON_DEFAULT_INDICATOR, {
            name: "ObviousSettings.Setting.ShowNonDefaultIndicatorsName",
            hint: "ObviousSettings.Setting.ShowNonDefaultIndicatorsHint",
            scope: "client",
            config: true,
            default: true,
            type: Boolean,
        });

        game.settings.register(MODULE_ID, this.SHOW_HIDDEN_SETTINGS, {
            name: "ObviousSettings.Setting.ShowHiddenSettingsName",
            hint: "ObviousSettings.Setting.ShowHiddenSettingsHint",
            scope: "client",
            config: true,
            default: false,
            type: Boolean,
        });
    }

    get showNonDefaultIndicator(): boolean {
        return game.settings.get(MODULE_ID, this.SHOW_NON_DEFAULT_INDICATOR) as unknown as boolean;
    }

    get showHiddenSettings(): boolean {
        return game.settings.get(MODULE_ID, this.SHOW_HIDDEN_SETTINGS) as unknown as boolean;
    }
}

export { Settings };
