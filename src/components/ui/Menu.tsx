import { useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface MenuItem {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  children?: MenuItem[];
}

interface MenuProps {
  trigger: ReactNode;
  items: MenuItem[];
  triggerClassName?: string;
  ariaLabel?: string;
  align?: "start" | "center";
}

const SUBMENU_CLOSE_DELAY_MS = 220;

function MenuRow({
  item,
  onClose,
}: {
  item: MenuItem;
  onClose: () => void;
}) {
  const [subOpen, setSubOpen] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const openSubmenu = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setSubOpen(true);
  };

  const scheduleCloseSubmenu = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      setSubOpen(false);
      closeTimerRef.current = null;
    }, SUBMENU_CLOSE_DELAY_MS);
  };

  if (item.children && item.children.length > 0) {
    const allLeaves = item.children.every((child) => !child.children?.length);
    const scrollClass =
      allLeaves && item.children.length > 8 ? " ui-menu__panel--scroll" : "";

    return (
      <div
        className="ui-menu__submenu"
        onMouseEnter={openSubmenu}
        onMouseLeave={scheduleCloseSubmenu}
      >
        <button
          type="button"
          role="menuitem"
          className="ui-menu__item ui-menu__item--submenu"
          disabled={item.disabled}
          aria-haspopup="menu"
          aria-expanded={subOpen}
        >
          <span>{item.label}</span>
          <IconChevronRight />
        </button>
        <div
          className={`ui-menu__panel ui-menu__panel--sub${scrollClass}${subOpen ? " ui-menu__panel--sub-open" : ""}`}
          role="menu"
          aria-hidden={!subOpen}
        >
          {item.children.map((child) => (
            <MenuRow key={child.label} item={child} onClose={onClose} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      role="menuitem"
      className="ui-menu__item"
      disabled={item.disabled}
      onClick={() => {
        item.onClick?.();
        onClose();
      }}
    >
      {item.label}
    </button>
  );
}

export function Menu({
  trigger,
  items,
  triggerClassName = "",
  ariaLabel,
  align = "start",
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className={`ui-menu ui-menu--align-${align} ${open ? "ui-menu--open" : ""}`}
    >
      <button
        type="button"
        className={`ui-menu__trigger ${triggerClassName}`.trim()}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((current) => !current)}
      >
        {trigger}
      </button>

      {open ? (
        <div id={menuId} className="ui-menu__panel" role="menu">
          {items.map((item) => (
            <MenuRow key={item.label} item={item} onClose={() => setOpen(false)} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function IconChevronRight() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
