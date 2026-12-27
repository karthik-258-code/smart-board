const PATHS = {
  boards: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  undo: 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3', redo: 'M15 6l5 5-5 5M20 11H10a5 5 0 0 0 0 10h3',
  select: 'M5 3l5.5 16 2.6-6.4L19.5 10z', hand: 'M8 12V6a1.6 1.6 0 0 1 3.2 0v5M11.2 10V4.6a1.6 1.6 0 0 1 3.2 0V11M14.4 11V6.4a1.6 1.6 0 0 1 3.2 0V14a7 7 0 0 1-13 3.4L3 13.6a1.7 1.7 0 0 1 2.9-1.7L8 14.5',
  shape: 'M3 9h10v11H3zM13.5 13.5a5.5 5.5 0 1 0-6-6', line: 'M5 19L19 5M11 5h8v8', text: 'M5 7V5h14v2M12 5v14M9 19h6', note: 'M4 4h16v10l-6 6H4zM20 14h-6v6',
  insert: 'M12 5v14M5 12h14', laser: 'M4 20l7-7M14 4v3M20 10h-3M18.5 5.5l-2 2M11 13l2.5-2.5', tools: 'M4 7h16v12H4zM9 7V4h6v3M4 12h16M12 11v3',
  previous: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', pages: 'M8 4h12v12H8zM4 8v12h12', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  share: 'M12 15V4M8 8l4-4 4 4M5 13v6h14v-6', present: 'M3 5h18v11H3zM12 16v4M8 20h8', help: 'M9 9a3 3 0 1 1 4 2.8c-.8.4-1 1-1 2.2M12 17.5v.5', close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01', delete: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', copy: 'M8 8h12v12H8zM16 8V4H4v12h4', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3', unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1',
  group: 'M4 4h9v9H4zM11 11h9v9h-9z', front: 'M8 8h12v12H8zM4 4h8', edit: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', picture: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9h.01', pdf: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 16.5h6',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5', plot: 'M4 4v16h16M6 15c3 0 3-8 6-8s3 5 7 5', question: 'M4 4h16v13h-9l-4 4v-4H4zM10 9a2 2 0 1 1 2.8 1.8c-.6.3-.8.6-.8 1.2M12 14.5v.1',
  timer: 'M12 8v5l3 2M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM9 2h6', spotlight: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 2v2M12 20v2M2 12h2M20 12h2', curtain: 'M3 4h18v9H3zM3 17h18M12 13v4', picker: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-4 2.5-6 6-6s6 2 6 6M17 5l1 2 2 .3-1.5 1.5.4 2.2-1.9-1-1.9 1',
  record: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', ruler: 'M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4', protractor: 'M3 17a9 9 0 0 1 18 0zM12 17l4-6', replay: 'M5 5v5h5M5.5 10a7.5 7.5 0 1 1-1 5', clear: 'M4 6h16M7 11h10M10 16h4',
  play: 'M7 4v16l13-8z', pause: 'M8 5v14M16 5v14', up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3.5 2.5-5 6-5s6 1.5 6 5M16 11a3 3 0 0 0 0-6M18 14c2 .6 3 2.2 3 5', fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  alignLeft: 'M4 4v16M8 7h12M8 14h7', alignCentre: 'M12 4v16M5 7h14M8 14h8', alignRight: 'M20 4v16M4 7h12M9 14h7', alignTop: 'M4 4h16M7 8v12M14 8v7', alignMiddle: 'M4 12h16M7 5v14M14 8v8', alignBottom: 'M4 20h16M7 4v12M14 9v7', spreadX: 'M4 4v16M20 4v16M12 7v10', spreadY: 'M4 4h16M4 20h16M7 12h10',
} as const
export type IconName = keyof typeof PATHS

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
}
