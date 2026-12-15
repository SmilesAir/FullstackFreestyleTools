import Link from 'next/link';
import { getEvent, getEventCommittee, getEventJudges, getEventPlayers, listDivisions, listEvents } from '@/lib/event-creator-queries';
import { DIVISION_NAMES } from '@/lib/event-creator';
import { NewEventForm } from './_components/NewEventForm';
import { NewDivisionForm } from './_components/NewDivisionForm';
import { EventPlayingToggle } from './_components/EventPlayingToggle';
import { EventRosterPasteForm } from './_components/EventRosterPasteForm';
import { RegistrationTeamsForm } from './_components/RegistrationTeamsForm';
import { Collapsible } from './_components/Collapsible';
import { EventDiscordSettings } from './_components/EventDiscordSettings';
import { EventCommitteeSettings } from './_components/EventCommitteeSettings';
import { EventJudgesSettings } from './_components/EventJudgesSettings';
import { getEventDiscordStatus } from '@/lib/discord';
import { Tabs, type Tab } from '../_components/Tabs';
import { DivisionView } from './_components/division/DivisionView';
import { getT } from '@/lib/i18n/server';

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<{ event?: string; division?: string }>;
}) {
  const { event: eventParam, division: divisionParam } = await searchParams;
  const t = await getT();

  // Independent queries run together (each DB round trip is ~100ms).
  const [events, selected, unsortedDivisions, players, discord, committee, judges] = await Promise.all([
    listEvents(),
    eventParam ? getEvent(eventParam) : null,
    eventParam ? listDivisions(eventParam) : [],
    eventParam ? getEventPlayers(eventParam) : [],
    eventParam ? getEventDiscordStatus(eventParam) : null,
    eventParam ? getEventCommittee(eventParam) : null,
    eventParam ? getEventJudges(eventParam) : null,
  ]);
  const divisions = selected
    ? unsortedDivisions.sort(
        (a, b) =>
          DIVISION_NAMES.indexOf(a.division_name as (typeof DIVISION_NAMES)[number]) -
          DIVISION_NAMES.indexOf(b.division_name as (typeof DIVISION_NAMES)[number])
      )
    : [];
  const existing = new Set(divisions.map((d) => d.division_name));
  const missing = DIVISION_NAMES.filter((n) => !existing.has(n));
  const eventsHref = selected ? `/events?event=${selected.id}` : '/events';

  const eventsContent = (
    <div className="flex flex-col gap-6">
      <NewEventForm />

      {selected && (
        // The selected event's own settings, each a collapsible card.
        <section className="flex flex-col gap-3 rounded border border-gray-300 p-3">
          <div>
            <div className="font-semibold">{selected.event_name}</div>
            <div className="text-xs text-gray-500">
              {t.events.eventSummary(selected.start_date, selected.end_date)}
            </div>
          </div>

          <Collapsible
            title={`Discord${discord?.channel ? ` · #${discord.channel.name}` : ''}`}
            variant="card"
            defaultOpen={!discord?.channelId}
          >
            <EventDiscordSettings eventId={selected.id} status={discord!} />
          </Collapsible>

          <Collapsible title={t.events.committee(committee!.members.length)} variant="card" defaultOpen={false}>
            <EventCommitteeSettings
              // Remounts after a save's refresh, so the list starts from what was stored.
              key={committee!.members.map((m) => m.id).join()}
              eventId={selected.id}
              members={committee!.members}
              error={committee!.error}
            />
          </Collapsible>

          <Collapsible title={t.events.addWithClaude} variant="card" defaultOpen={false}>
            <EventRosterPasteForm eventId={selected.id} existing={divisions.map((d) => d.division_name)} />
          </Collapsible>

          <Collapsible title={t.events.addFromRegistration} variant="card" defaultOpen={false}>
            <RegistrationTeamsForm eventId={selected.id} existing={divisions.map((d) => d.division_name)} />
          </Collapsible>

          <Collapsible title={t.events.players(players.length)} variant="card" defaultOpen={false}>
            {players.length === 0 ? (
              <p className="text-sm text-gray-500">{t.events.noPlayers}</p>
            ) : (
              <ul className="grid max-h-80 gap-x-6 gap-y-1 overflow-y-auto text-sm sm:grid-cols-2">
                {players.map((p) => (
                  <li key={p.id} className="flex items-baseline justify-between gap-2 border-b border-gray-100 py-0.5">
                    <span>
                      {p.name}
                      {p.country && <span className="ml-1 text-xs text-gray-500">{p.country}</span>}
                      <span className="ml-1 text-xs text-gray-500">{t.events.pts(Math.round(p.points))}</span>
                    </span>
                    <span className="text-xs text-gray-500">{p.divisions.join(', ')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Collapsible>

          <Collapsible title={t.events.judgesList(judges!.members.length)} variant="card" defaultOpen={false}>
            <EventJudgesSettings
              // Remounts after a save's refresh, so the list starts from what was stored.
              key={judges!.members.map((m) => m.id).join()}
              eventId={selected.id}
              members={judges!.members}
              error={judges!.error}
            />
          </Collapsible>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{t.headJudge.recentEvents}</h2>
        {events.length === 0 && <p className="text-sm text-gray-500">{t.headJudge.noEvents}</p>}
        {events.map((e) => (
          <div
            key={e.id}
            className={`flex items-center gap-3 rounded border hover:bg-gray-50 ${e.id === selected?.id ? 'border-foreground bg-gray-50' : 'border-gray-300'}`}
          >
            <Link href={`/events?event=${e.id}`} className="min-w-0 flex-1 p-3">
              <div className="font-medium text-blue-600">
                {e.event_name}
                {e.is_hidden && <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">{t.events.hidden}</span>}
              </div>
              <div className="text-xs text-gray-500">
                {t.headJudge.eventLine(e.start_date, e.end_date, e.division_count, e.player_count)}
              </div>
            </Link>
            <div className="pr-3">
              <EventPlayingToggle eventId={e.id} playing={e.is_playing} />
            </div>
          </div>
        ))}
      </section>
    </div>
  );

  const tabs: Tab[] = [{ id: 'events', label: t.headJudge.tabs.events, href: eventsHref, content: eventsContent }];
  if (selected) {
    for (const d of divisions) {
      tabs.push({
        id: d.id,
        label: d.division_name,
        status: d.is_hidden ? 'draft' : 'published',
        href: `/events?event=${selected.id}&division=${d.id}`,
        content: <DivisionView eventId={selected.id} divisionId={d.id} divisionName={d.division_name} siblings={divisions} />,
      });
    }
    // Only exists while some division types are unused.
    if (missing.length > 0) {
      tabs.push({
        id: 'new',
        label: t.events.newDivisionTab,
        href: `/events?event=${selected.id}&division=new`,
        content: <NewDivisionForm key={missing.join()} eventId={selected.id} available={[...missing]} />,
      });
    }
  }
  const initialActive = tabs.some((t) => t.id === divisionParam) ? (divisionParam as string) : 'events';

  return (
    <main className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold">{t.tools.event_creator.label}</h1>
        {selected && (
          <div className="mt-1 text-xs text-gray-500">
            {t.headJudge.eventLabel} <span className="font-medium text-gray-700">{selected.event_name}</span>
          </div>
        )}
      </div>

      <div>
        <Tabs tabs={tabs} initialActive={initialActive} />
      </div>
    </main>
  );
}
