use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    #[serde(default)]
    pub game_directory: Option<String>,
    pub ram_mb: u32,
    #[serde(default)]
    pub graphics_adapter: Option<String>,
    pub show_console_on_launch: bool,
    pub close_launcher_on_game_start: bool,
    pub check_game_processes: bool,

    pub resolution_width: Option<u32>,
    pub resolution_height: Option<u32>,

    pub show_snapshots: bool,
    pub show_alpha_versions: bool,
    #[serde(default)]
    pub forge_ipv6_download: bool,
    #[serde(default = "default_forge_proxy_fallback_enabled")]
    pub forge_proxy_fallback: bool,
    #[serde(default = "default_download_source")]
    pub download_source: String,
    #[serde(default = "default_world_auto_backup")]
    pub world_auto_backup: bool,
    #[serde(default = "default_launch_preflight")]
    pub launch_preflight: bool,

    pub notify_new_update: bool,
    pub notify_new_message: bool,
    pub notify_system_message: bool,
    #[serde(default = "default_notifications_auto_clear")]
    pub notifications_auto_clear: String,

    pub check_updates_on_start: bool,
    pub auto_install_updates: bool,

    pub open_launcher_on_profiles_tab: bool,

    #[serde(default = "default_ui_sounds_enabled")]
    pub ui_sounds_enabled: bool,

    #[serde(default = "default_discord_rpc_enabled")]
    pub discord_rpc_enabled: bool,

    #[serde(default)]
    pub minimize_to_tray_on_close: bool,

    #[serde(default)]
    pub autostart_enabled: bool,

    #[serde(default)]
    pub animations_disabled: bool,

    #[serde(default)]
    pub background_animation_disabled: bool,

    #[serde(default)]
    pub thematic_decorations_disabled: bool,
    pub winter_snow_mode: String,

    #[serde(default = "default_show_launcher_banners")]
    pub show_launcher_banners: bool,

    #[serde(default = "default_interface_language")]
    pub interface_language: String,

    pub background_accent_color: String,
    pub background_image_url: Option<String>,

    #[serde(default)]
    pub adaptive_accent_enabled: bool,

    #[serde(default = "default_background_blur_enabled")]
    pub background_blur_enabled: bool,

    #[serde(default)]
    pub split_view_enabled: bool,

    #[serde(default = "default_sidebar_position")]
    pub sidebar_position: String,

    #[serde(default)]
    pub onboarding_completed: bool,

    #[serde(default)]
    pub custom_theme_id: Option<String>,

    #[serde(default)]
    pub custom_theme_hot_reload: bool,
}

pub fn default_sidebar_position() -> String {
    "left".to_string()
}

pub fn default_interface_language() -> String {
    "ru".to_string()
}

pub fn default_background_blur_enabled() -> bool {
    true
}

pub fn default_forge_proxy_fallback_enabled() -> bool {
    true
}

pub fn default_download_source() -> String {
    "auto".to_string()
}

pub fn default_launch_preflight() -> bool {
    true
}

pub fn default_world_auto_backup() -> bool {
    true
}

pub fn default_notifications_auto_clear() -> String {
    "off".to_string()
}

pub fn default_ui_sounds_enabled() -> bool {
    true
}

pub fn default_discord_rpc_enabled() -> bool {
    true
}

pub fn default_show_launcher_banners() -> bool {
    true
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            game_directory: None,
            ram_mb: 4096,
            graphics_adapter: None,
            show_console_on_launch: false,
            close_launcher_on_game_start: false,
            check_game_processes: true,
            resolution_width: None,
            resolution_height: None,
            show_snapshots: false,
            show_alpha_versions: false,
            forge_ipv6_download: false,
            forge_proxy_fallback: true,
            download_source: default_download_source(),
            world_auto_backup: default_world_auto_backup(),
            launch_preflight: default_launch_preflight(),
            notify_new_update: true,
            notify_new_message: true,
            notify_system_message: true,
            notifications_auto_clear: default_notifications_auto_clear(),
            check_updates_on_start: true,
            auto_install_updates: false,
            open_launcher_on_profiles_tab: false,
            ui_sounds_enabled: true,
            discord_rpc_enabled: true,
            minimize_to_tray_on_close: false,
            autostart_enabled: false,
            animations_disabled: false,
            background_animation_disabled: false,
            thematic_decorations_disabled: false,
            winter_snow_mode: "falling".into(),
            show_launcher_banners: true,
            interface_language: "ru".to_string(),
            background_accent_color: "#ffffff".to_string(),
            background_image_url: None,
            adaptive_accent_enabled: false,
            background_blur_enabled: true,
            split_view_enabled: false,
            sidebar_position: default_sidebar_position(),
            onboarding_completed: false,
            custom_theme_id: None,
            custom_theme_hot_reload: false,
        }
    }
}

