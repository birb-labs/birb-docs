export type Kind = 'project' | 'tech' | 'device' | 'third_party';

export const SECTIONS: { kind: Kind; path: string; label: string; single: string; empty: string }[] = [
  { kind: 'project', path: '/', label: 'Projects', single: 'project', empty: 'No projects match.' },
  { kind: 'tech', path: '/tech', label: 'Technologies', single: 'technology', empty: 'No technologies match.' },
  { kind: 'device', path: '/devices', label: 'Devices', single: 'device', empty: 'No devices match.' },
  { kind: 'third_party', path: '/third-party', label: 'Third-party', single: 'third-party project', empty: 'Nothing matches.' },
];

export const sectionOf = (kind: string) => SECTIONS.find((s) => s.kind === kind) ?? SECTIONS[0];
