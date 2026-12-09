'use client';

import {
  ArrowLeft,
  CalendarClock,
  CalendarDays,
  FolderOpen,
  LayoutDashboard,
  ListChecks,
  Megaphone,
  Settings,
  Sparkles,
  ShoppingBag,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { MilaAvatar } from '@/components/mila';
import { useMilaShows } from '@/features/ai/use-mila-shows';
import { parseEventPath } from '@/lib/event-path';
import { cn } from '@/lib/utils';
import { BrandLogo } from './brand-logo';

type NavLabel =
  | `nav.${'events' | 'myTasks' | 'suppliers' | 'members'}`
  | `eventTabs.${'overview' | 'mila' | 'tasks' | 'planning' | 'promotion' | 'files' | 'budget' | 'suppliers' | 'settings'}`;

interface NavItem {
  label: NavLabel;
  href: string;
  icon: LucideIcon;
  /** Matches only the exact href, not its children (an event's overview). */
  exact?: boolean;
  /** Mila's own tab: her face for an icon, and her colors. */
  mila?: boolean;
}

const ORGANIZATION_NAV: NavItem[] = [
  { label: 'nav.events', href: '/events', icon: CalendarDays },
  { label: 'nav.myTasks', href: '/tasks', icon: ListChecks },
  { label: 'nav.suppliers', href: '/suppliers', icon: ShoppingBag },
  { label: 'nav.members', href: '/members', icon: Users },
];

/** An event's sections; Mila's tab only where she shows (`useMilaShows`). */
function eventNav(eventId: string, mila: boolean): NavItem[] {
  const base = `/events/${eventId}`;
  return [
    // Mila first, the event's work in the middle, its files and settings last.
    ...(mila
      ? [{ label: 'eventTabs.mila', href: `${base}/mila`, icon: Sparkles, mila: true } as const]
      : []),
    { label: 'eventTabs.overview', href: base, icon: LayoutDashboard, exact: true },
    { label: 'eventTabs.tasks', href: `${base}/tasks`, icon: ListChecks },
    { label: 'eventTabs.planning', href: `${base}/planning`, icon: CalendarClock },
    { label: 'eventTabs.promotion', href: `${base}/promotion`, icon: Megaphone },
    { label: 'eventTabs.budget', href: `${base}/budget`, icon: Wallet },
    { label: 'eventTabs.suppliers', href: `${base}/suppliers`, icon: ShoppingBag },
    { label: 'eventTabs.files', href: `${base}/files`, icon: FolderOpen },
    { label: 'eventTabs.settings', href: `${base}/settings`, icon: Settings },
  ];
}

/**
 * Organization-level navigation, or an event's switcher and sections while inside that event. The
 * event switcher and the user menu (which also switches organizations) stream in as slots.
 */
export function AppSidebar({ eventSwitcher, user }: { eventSwitcher: ReactNode; user: ReactNode }) {
  const { setOpenMobile } = useSidebar();

  return (
    <Sidebar>
      <SidebarHeader className="px-3 pt-5">
        <Link href="/events" className="px-2" onClick={() => setOpenMobile(false)}>
          <BrandLogo />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            {/* The pathname is request data on dynamic routes, so it streams in. */}
            <Suspense fallback={<NavMenu pathname={null} eventSwitcher={null} />}>
              <CurrentNavMenu eventSwitcher={eventSwitcher} />
            </Suspense>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="px-3 pb-4">{user}</SidebarFooter>
    </Sidebar>
  );
}

function CurrentNavMenu({ eventSwitcher }: { eventSwitcher: ReactNode }) {
  return <NavMenu pathname={usePathname()} eventSwitcher={eventSwitcher} />;
}

function NavMenu({
  pathname,
  eventSwitcher,
}: {
  pathname: string | null;
  eventSwitcher: ReactNode;
}) {
  const t = useTranslations();
  const { setOpenMobile } = useSidebar();
  const eventId = parseEventPath(pathname)?.eventId ?? null;
  const mila = useMilaShows(eventId, pathname);
  const items = eventId ? eventNav(eventId, mila) : ORGANIZATION_NAV;

  return (
    <div className="flex flex-col gap-3">
      {eventId && (
        <Link
          href="/events"
          onClick={() => setOpenMobile(false)}
          className="inline-flex w-fit items-center gap-1.5 rounded-full px-4 py-1 text-sm font-bold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ArrowLeft className="size-4" aria-hidden />
          {t('nav.events')}
        </Link>
      )}
      {eventId && <div className="px-1 pb-1">{eventSwitcher}</div>}
      <SidebarMenu className="gap-1">
        {items.map((item) => (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton
              asChild
              isActive={isActive(pathname, item)}
              className={cn(
                'h-11 rounded-card px-4 font-semibold data-[active=true]:font-bold data-[active=true]:shadow-soft',
                item.mila &&
                  'text-mila-ink hover:bg-mila-tint hover:text-mila-ink data-[active=true]:bg-mila-gradient-soft data-[active=true]:text-mila-ink',
              )}
            >
              <Link href={item.href} onClick={() => setOpenMobile(false)}>
                {item.mila ? <MilaAvatar size="xs" /> : <item.icon />}
                <span>{t(item.label)}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </div>
  );
}

function isActive(pathname: string | null, item: NavItem): boolean {
  if (!pathname) return false;
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
