interface IconProps {
  children: React.ReactNode;
}

function Icon({ children }: IconProps) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-[18px] fill-none stroke-current" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

/** One icon per action; every surface offering the same action renders the same icon. */
export const ACTION_ICONS = {
  menu: (
    <Icon>
      {[4, 10, 16].map((x) => (
        <circle key={x} cx={x} cy="10" r="1.6" className="fill-current stroke-none" />
      ))}
    </Icon>
  ),
  drag: (
    <Icon>
      <path d="M4 6h12M4 10h12M4 14h12" />
    </Icon>
  ),
  graph: (
    <Icon>
      <circle cx="5" cy="4.5" r="1.8" />
      <circle cx="5" cy="15.5" r="1.8" />
      <circle cx="14.5" cy="8" r="1.8" />
      <path d="M5 6.3v7.4M14.5 9.8c0 3-3 3.2-9.5 4" />
    </Icon>
  ),
  diff: (
    <Icon>
      <rect x="3.5" y="2.5" width="13" height="15" rx="2" />
      <path d="M7 7h6M10 4.8v4.4M7 13.5h6" />
    </Icon>
  ),
  doc: (
    <Icon>
      <path d="M5.5 2.5h6l3.5 3.5v10a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 16V4a1.5 1.5 0 0 1 1.5-1.5z" />
      <path d="M11.5 2.5V6H15M7 10h6M7 13.5h4" />
    </Icon>
  ),
  search: (
    <Icon>
      <circle cx="8.5" cy="8.5" r="5" />
      <path d="M12.3 12.3 16.5 16.5" />
    </Icon>
  ),
  files: (
    <Icon>
      <path d="M2.5 5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5H11a1.5 1.5 0 0 1 1.5 1.5V8" />
      <path d="M2.5 5v8.5A1.5 1.5 0 0 0 4 15h3" />
      <path d="M10 9h3.5l2.5 2.5v4a1.5 1.5 0 0 1-1.5 1.5H10A1.5 1.5 0 0 1 8.5 15.5v-5A1.5 1.5 0 0 1 10 9z" />
    </Icon>
  ),
  worktree: (
    <Icon>
      <path d="M2.5 6.5a2 2 0 0 1 2-2h3l1.6 1.8h6.4a2 2 0 0 1 2 2v6.7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z" />
      <path d="M10 9.5v4M8 11.5h4" />
    </Icon>
  ),
  conductor: (
    <Icon>
      <circle cx="10" cy="4.5" r="2" />
      <circle cx="4.5" cy="15" r="2" />
      <circle cx="15.5" cy="15" r="2" />
      <path d="M10 6.5v3.5M10 10 5.6 13.3M10 10l4.4 3.3" />
    </Icon>
  ),
  session: (
    <Icon>
      <path d="M3.5 5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H9l-3.5 3v-3a2 2 0 0 1-2-2z" />
      <path d="M10 5.8v5M7.5 8.3h5" />
    </Icon>
  ),
  terminal: (
    <Icon>
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      <path d="m6 8 2.5 2L6 12M10.5 12.5h3.5" />
    </Icon>
  ),
  rename: (
    <Icon>
      <path d="M12.8 3.7a1.8 1.8 0 0 1 2.5 2.5L7 14.5l-3.3.8.8-3.3z" />
      <path d="M11.5 5l2.5 2.5" />
    </Icon>
  ),
  focus: (
    <Icon>
      <circle cx="10" cy="10" r="6.5" />
      <circle cx="10" cy="10" r="2.2" />
      <path d="M10 1.5v2.5M10 16v2.5M1.5 10H4M16 10h2.5" />
    </Icon>
  ),
  newWindow: (
    <Icon>
      <path d="M8.5 3.5h-4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
      <path d="M12 2.5h5.5V8M17.5 2.5l-7 7" />
    </Icon>
  ),
  remove: (
    <Icon>
      <path d="M3.5 5.5h13M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" />
      <path d="M5 5.5l.8 10.1a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L15 5.5M8.5 8.5v5M11.5 8.5v5" />
    </Icon>
  ),
  freezeToComment: (
    <Icon>
      <path d="M3.5 5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H9l-3.5 3v-3a2 2 0 0 1-2-2z" />
      <path d="M8.3 6.2v4.2M11.7 6.2v4.2" />
    </Icon>
  ),
  liveScreen: (
    <Icon>
      <rect x="5" y="2.5" width="10" height="15" rx="2" />
      <path d="M8.5 7.5v5l4-2.5z" className="fill-current" />
    </Icon>
  ),
  foldedDevice: (
    <Icon>
      <rect x="6" y="3" width="8" height="14" rx="2" />
      <path d="M8 3v14" />
    </Icon>
  ),
  halfFoldedDevice: (
    <Icon>
      <path d="M10 5.5 3.5 3.5v11L10 16.5l6.5-2v-11zM10 5.5v11" />
    </Icon>
  ),
  openDevice: (
    <Icon>
      <rect x="2.5" y="4" width="15" height="12" rx="2" />
      <path d="M10 4v12" />
    </Icon>
  ),
  back: (
    <Icon>
      <path d="M7.5 5 3.5 9l4 4M3.5 9H12a4 4 0 0 1 0 8H9" />
    </Icon>
  ),
  home: (
    <Icon>
      <path d="M3.5 9.5 10 3.5l6.5 6M5 8.5V16h10V8.5" />
    </Icon>
  ),
  appSwitcher: (
    <Icon>
      <rect x="7.5" y="3.5" width="9" height="13" rx="2" />
      <path d="M5 5v10M2.8 6.5v7" />
    </Icon>
  ),
  screenshot: (
    <Icon>
      <path d="M3 6.5V5a2 2 0 0 1 2-2h1.5M13.5 3H15a2 2 0 0 1 2 2v1.5M17 13.5V15a2 2 0 0 1-2 2h-1.5M6.5 17H5a2 2 0 0 1-2-2v-1.5" />
      <circle cx="10" cy="10" r="2.8" />
    </Icon>
  ),
  record: (
    <Icon>
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="10" r="3" className="fill-current" />
    </Icon>
  ),
  stopRecording: (
    <Icon>
      <circle cx="10" cy="10" r="7" className="stroke-accent" />
      <rect x="7.3" y="7.3" width="5.4" height="5.4" rx="1" className="fill-accent stroke-accent" />
    </Icon>
  ),
  turnDevice: (
    <Icon>
      <rect x="6" y="7" width="8" height="10" rx="1.6" />
      <path d="M4 7.5A6.5 6.5 0 0 1 15.5 4.5M15.8 1.8v3h-3" />
    </Icon>
  ),
  power: (
    <Icon>
      <path d="M10 2.5v7" />
      <path d="M6 5a6.5 6.5 0 1 0 8 0" />
    </Icon>
  ),
  deviceHub: (
    <Icon>
      <rect x="2" y="3.5" width="16" height="13" rx="2" />
      <path d="M7 3.5v13" />
      <rect x="10.5" y="6.5" width="4" height="7" rx="1" />
    </Icon>
  ),
};
