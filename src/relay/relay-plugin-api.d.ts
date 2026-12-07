/**
 * Relay plugin API surface.
 *
 * Copied verbatim from `relay-plugin-api.d.ts` in
 * https://github.com/No-Instructions/Relay (MIT), the file Relay itself
 * documents as the contract consumers copy. Do not extend these types locally.
 * Runtime shape is checked structurally in `RelayApi.ts`.
 */

export interface User {
	id: string;
	name: string;
	picture?: string;
	color?: string;
}

export type RelayEvent<T> = {
	action: "create" | "update" | "delete";
	record: T;
};

export interface ApiV0 {
	getUsers(): User[];
	getCurrentUser(): User | null;
	/**
	 * Idempotently register a text-file view type. Registrations persist across
	 * Relay reloads and are pruned when the consumer's view type definitively
	 * disappears from Obsidian's view registry.
	 */
	registerTextView(pluginId: string, viewType: string): void;
	/** Idempotently remove a persisted text-file view registration. */
	unregisterTextView(pluginId: string, viewType: string): void;
}

export interface Api {
	v0: ApiV0;
}

declare module "obsidian" {
	interface Workspace {
		on(name: "system3-relay:api-ready", callback: () => void): EventRef;
		trigger(name: "system3-relay:api-ready"): void;
		on(
			name: "system3-relay:v0:users",
			callback: (event: RelayEvent<User>) => void,
		): EventRef;
		trigger(name: "system3-relay:v0:users", event: RelayEvent<User>): void;
		on(
			name: "system3-relay:v0:current-user",
			callback: (event: RelayEvent<User | null>) => void,
		): EventRef;
		trigger(
			name: "system3-relay:v0:current-user",
			event: RelayEvent<User | null>,
		): EventRef;
	}
}
