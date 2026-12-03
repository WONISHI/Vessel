// @ts-nocheck
/* eslint-disable */
// Copyright (c) 2019-present, mhutchie. See ../LICENSE.
import * as fs from 'node:fs';
import { hostContext } from './vessel-host';
export const UNCOMMITTED = '*';
export const UNABLE_TO_FIND_GIT_MSG = '无法找到 Git 可执行文件';
export const getPathFromStr = (value: string) => value.replace(/\\/g, '/');
export const getPathFromUri = (value: { fsPath: string }) => getPathFromStr(value.fsPath);
export const pathWithTrailingSlash = (value: string) => value.endsWith('/') ? value : value + '/';
export const abbrevCommit = (hash: string) => hash.slice(0, 8);
export const realpath = (value: string, native = false): Promise<string> => new Promise(resolve => (native ? fs.realpath.native : fs.realpath)(value, (error, result) => resolve(error ? value : getPathFromStr(result))));
export function openGitTerminal(cwd: string, _binary: string, command: string[] | null, name: string) {
 hostContext.getStore()?.actions.push({ kind: 'terminal', cwd, command, name });
}
export function showErrorMessage(message: string) { hostContext.getStore()?.actions.push({ kind: 'error', message }); }
export const resolveSpawnOutput = undefined;
export interface GitExecutable {
	readonly path: string;
	readonly version: string;
}

export const enum GitVersionRequirement {
	FetchAndPruneTags = '2.17.0',
	GpgInfo = '2.4.0',
	PushStash = '2.13.2',
	TagDetails = '1.7.8'
}

export const enum VsCodeVersionRequirement {
	Codicons = '1.42.0'
}

/**
 * Checks whether a version is at least a required version.
 * @param version The version to check.
 * @param requiredVersion The minimum required version.
 * @returns TRUE => `version` is at least `requiredVersion`, FALSE => `version` is older than `requiredVersion`.
 */
export function doesVersionMeetRequirement(version: string, requiredVersion: GitVersionRequirement | VsCodeVersionRequirement) {
	const v1 = parseVersion(version);
	const v2 = parseVersion(requiredVersion);

	if (v1 === null || v2 === null) {
		// Unable to parse a version number
		return true;
	}

	if (v1.major > v2.major) return true; // Git major version is newer
	if (v1.major < v2.major) return false; // Git major version is older

	if (v1.minor > v2.minor) return true; // Git minor version is newer
	if (v1.minor < v2.minor) return false; // Git minor version is older

	if (v1.patch > v2.patch) return true; // Git patch version is newer
	if (v1.patch < v2.patch) return false; // Git patch version is older

	return true; // Versions are the same
}

/**
 * Parse a version number from a string.
 * @param version The string version number.
 * @returns The `major`.`minor`.`patch` version numbers.
 */
function parseVersion(version: string) {
	const match = version.trim().match(/^[0-9]+(\.[0-9]+|)(\.[0-9]+|)/);
	if (match === null) {
		// Unable to find a valid version number
		return null;
	}

	const comps = match[0].split('.');
	return {
		major: parseInt(comps[0], 10),
		minor: comps.length > 1 ? parseInt(comps[1], 10) : 0,
		patch: comps.length > 2 ? parseInt(comps[2], 10) : 0
	};
}

/**
 * Construct a message that explains to the user that the Git executable is not compatible with a feature.
 * @param executable The Git executable.
 * @param version The minimum required version.
 * @param feature An optional name for the feature.
 * @returns The message for the user.
 */
export function constructIncompatibleGitVersionMessage(executable: GitExecutable, version: GitVersionRequirement, feature?: string) {
	return 'A newer version of Git (>= ' + version + ') is required for ' + (feature ? feature : 'this feature') + '. Git ' + executable.version + ' is currently installed. Please install a newer version of Git to use this feature.';
}
