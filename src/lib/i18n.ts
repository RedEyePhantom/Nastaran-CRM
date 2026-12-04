import authDict from '../locales/fa/auth.json';
import commonDict from '../locales/fa/common.json';
import educationDict from '../locales/fa/education.json';
import managementDict from '../locales/fa/management.json';
import navigationDict from '../locales/fa/navigation.json';
import operationsDict from '../locales/fa/operations.json';
import portalsDict from '../locales/fa/portals.json';
import reportsDict from '../locales/fa/reports.json';
import workspaceDict from '../locales/fa/workspace.json';

type DictionaryTree = Record<string, unknown>;

const dictionaries: DictionaryTree = {
  ...commonDict,
  common: commonDict,
  auth: authDict,
  navigation: navigationDict,
  workspace: workspaceDict,
  management: managementDict,
  education: educationDict,
  operations: operationsDict,
  portals: portalsDict,
  reports: reportsDict,
};

function resolvePath(tree: DictionaryTree, key: string): string | undefined {
  const parts = key.split('.');
  let current: unknown = tree;

  for (let i = 0; i < parts.length; i += 1) {
    if (typeof current !== 'object' || current === null) {
      return undefined;
    }
    const record = current as Record<string, unknown>;
    const remainingKey = parts.slice(i).join('.');
    if (typeof record[remainingKey] === 'string') {
      return record[remainingKey];
    }
    const part = parts[i];
    if (part in record) {
      current = record[part];
    } else {
      return undefined;
    }
  }

  return typeof current === 'string' ? current : undefined;
}

export function t(
  key: string,
  params?: Record<string, string | number>,
): string {
  const template = resolvePath(dictionaries, key);
  if (!template) {
    return key;
  }

  if (!params) {
    return template;
  }

  return Object.entries(params).reduce((acc, [paramKey, paramValue]) => {
    return acc.replaceAll(`{${paramKey}}`, String(paramValue));
  }, template);
}
