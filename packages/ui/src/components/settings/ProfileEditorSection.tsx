import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Hub, EarnedHubBadge, MyCertification, ProfileAccountRef, ProfileDraftFields, ProfileEditorActions } from "../../types";
import { useCloseOnEscape } from "../../hooks/useCloseOnEscape";
import { AvatarChooser } from "./AvatarChooser";
import { CloseIcon } from "../Icons";
import { ProfileCard } from "../profile/ProfileCard";
import { ProfileScopeBar } from "../profile/ProfileScopeBar";
import { useCrestDraft, type CrestChoiceActions } from "../profile/useCrestDraft";
import { useHiddenBadges } from "../profile/useHiddenBadges";
import { earnedBadgeKey, hiddenOnHub, programLabel } from "../profile/hubBadges";
import type { CardHubBadge } from "../profile/ProfileBadges";
import { DEFAULT_CONTEXT, blankDraft, fromExternal, sameDraft, trimToNull, type Draft } from "../profile/profileDraft";
import { useDraftSection } from "./SettingsDraft";
import { PROFILE_PULL_MS, within } from "../../utils/within";
import { hubErrorText } from "../../utils/hubErrorText";

interface Props {
  hubs: Hub[];
  /** False until the app has gone through its saved hubs at startup: a card
   *  saved before that would reach none of them. */
  hubsReady?: boolean;
  /** Saved hubs that did not answer at startup and are not in `hubs`, by name. */
  awayHubs?: string[];
  account: ProfileAccountRef;
  // Managing the active account? Hub contexts need its live sessions; for a
  // non-active account only the (purely local) default profile is editable.
  isActive: boolean;
  // Active account's pubkey — hub profiles (incl. badges) are read via the
  // public profile endpoint, which is keyed by it.
  publicKey: string | null;
  // Lets the caller refresh meInfo/users when a saved hub is the active one.
  onHubProfileSaved?: (hubId: string) => void;
  actions: ProfileEditorActions;
  /** Which hub's crest to wear (hub-crest.md); active account only. */
  crest?: CrestChoiceActions;
  /** The onboarding profile step: the default profile only, no context
   *  picker, and Continue / Skip in place of Save. */
  onboarding?: { onSaved: () => void; onSkip: () => void };
}

// One card drawn as others see it, edited in place, over many contexts: "Scheda
// per" picks the card for every hub or one hub's own. Edits are kept as
// per-context drafts and the page's one Save persists all of them: default →
// local scoped storage, each hub → its own session (PATCH /me). Hub badges
// hidden on the shared card are kept in the default profile and reach each
// following hub as that hub's own `hidden_badges`.

//
// The card for all hubs is synced between the user's devices, so it is asked
// for before the editor opens: an older one would be saved over it.
export function ProfileEditorSection(props: Props) {
  const { t } = useTranslation();
  const { account, isActive, onboarding, actions, hubsReady = true } = props;
  const pull = isActive && !onboarding ? actions.pullDefaultProfile : undefined;
  const [pulledFor, setPulledFor] = useState<string | null>(null);
  useEffect(() => {
    if (!pull) return;
    let live = true;
    void within(pull(), PROFILE_PULL_MS).then(() => { if (live) setPulledFor(account.id); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.id, !pull]);
  if ((pull && pulledFor !== account.id) || (isActive && !onboarding && !hubsReady)) return <p className="muted">{t("app.loading")}</p>;
  return <ProfileEditor {...props} />;
}

function ProfileEditor({ hubs, awayHubs = [], account, isActive, publicKey, onHubProfileSaved, actions, crest, onboarding }: Props) {
  const { t } = useTranslation();
  const [context, setContext] = useState<string>(DEFAULT_CONTEXT);
  const [clean, setClean] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [baselines, setBaselines] = useState<Record<string, Draft>>({});
  // Badges earned on each hub, and whether that hub can hide them (`badges.hide`).
  const [badgesByCtx, setBadgesByCtx] = useState<Record<string, { badges: EarnedHubBadge[]; hides: boolean; earned: boolean }>>({});
  const [choosingAvatar, setChoosingAvatar] = useState(false);
  useCloseOnEscape(() => setChoosingAvatar(false), choosingAvatar);
  const [status, setStatus] = useState<"idle" | "loading" | "saving" | "saved">("idle");
  const [error, setError] = useState<"no_session" | "name_required" | string | null>(null);
  const [hasDefault, setHasDefault] = useState(false);
  // Hubs that did not answer when the card for all hubs was last saved.
  const [missedHubs, setMissedHubs] = useState<string[]>([]);
  // Hub contexts following the default profile: they mirror the default
  // draft LIVE (later default edits carry over) until the user edits a field
  // in that context, which detaches it. "Use default" links; typing unlinks.
  // Told from the cards at every opening and never stored: a stored link would
  // outlive an edit made on another device, and show that hub's own card as a
  // change to save.
  const [following, setFollowing] = useState<Set<string>>(new Set());
  // Hubs the user sent back to the card for all: theirs is replaced on Save,
  // whatever another device made of it meanwhile.
  const [sentBack, setSentBack] = useState<Set<string>>(new Set());

  const isDefault = context === DEFAULT_CONTEXT;
  const contextHub = hubs.find((h) => h.hub_id === context);
  const isFollowing = following.has(context);
  // The default draft as one hub holds it: badge ids are per hub, so its
  // share of the hidden list is only its own badges.
  const asHubCard = (c: string, d: Draft, info: { badges: EarnedHubBadge[]; hides: boolean } | undefined = badgesByCtx[c]): Draft => ({
    ...d,
    hidden_badges: info?.hides ? hiddenOnHub(d.hidden_badges, info.badges) : [],
  });
  // What a context actually shows/saves: the default draft when following.
  const effectiveOf = (c: string): Draft | undefined => {
    const def = drafts[DEFAULT_CONTEXT];
    return following.has(c) ? def && asHubCard(c, def) : drafts[c];
  };
  const draft = effectiveOf(context);

  // A different account means different profiles everywhere: reset to just
  // its default context. We seed the default draft HERE rather than leaving
  // it to the context-loader effect below — that effect is keyed on
  // [context, account.id], so when the context was already DEFAULT before the
  // switch it wouldn't re-run, and the card would render with no draft (it
  // vanished). Seeding synchronously keeps the card populated across a switch.
  useEffect(() => {
    const loaded = actions.loadDefaultProfile(account.id);
    const d = loaded ? fromExternal(loaded) : blankDraft();
    setDrafts({ [DEFAULT_CONTEXT]: d });
    setBaselines({ [DEFAULT_CONTEXT]: d });
    setBadgesByCtx({});
    setContext(DEFAULT_CONTEXT);
    setHasDefault(loaded !== null);
    setFollowing(new Set());
    setSentBack(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.id]);

  /** A hub's card as it is now, and which badges it can hide. */
  async function readHub(id: string, pubkey: string) {
    const p = await actions.getMyProfileOnHub(id, pubkey);
    return { card: fromExternal(p), info: { badges: p.badges, hides: p.hides_badges, earned: !!p.lists_earned_badges } };
  }

  // Every hub's card is read, opened or not: a default edit has to reach the
  // hubs that follow it. Hubs without a live session are silently left out:
  // they can't be written right now anyway.
  useEffect(() => {
    if (!publicKey || onboarding || !isActive) return;
    for (const { hub_id: id } of hubs) {
      if (baselines[id]) continue;
      readHub(id, publicKey)
        .then(({ card: d, info }) => {
          setBaselines((b) => (b[id] ? b : { ...b, [id]: d }));
          setDrafts((ds) => (ds[id] ? ds : { ...ds, [id]: d }));
          const saved = actions.loadDefaultProfile(account.id);
          if (saved && sameDraft(d, asHubCard(id, fromExternal(saved), info))) {
            setFollowing((s) => new Set([...s, id]));
          }
          setBadgesByCtx((m) => ({ ...m, [id]: info }));
        })
        .catch(() => { /* offline hub — see comment above */ });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.id, publicKey, hubs]);

  // Hub contexts vanish when managing a non-active account; snap back.
  useEffect(() => {
    if (!isActive) setContext(DEFAULT_CONTEXT);
  }, [isActive, account.id]);

  // Load a context's baseline the first time it's opened. Already-loaded
  // contexts keep their draft — that's what lets edits survive switching.
  useEffect(() => {
    setChoosingAvatar(false);
    if (error === "no_session" || (error && error !== "name_required")) setError(null);
    if (baselines[context]) return;
    if (context === DEFAULT_CONTEXT) {
      // Usually already seeded by the account-reset effect; this covers a
      // direct switch back to Default that somehow finds no baseline.
      const loaded = actions.loadDefaultProfile(account.id);
      const d = loaded ? fromExternal(loaded) : blankDraft();
      setBaselines((b) => ({ ...b, [context]: d }));
      setDrafts((ds) => ({ ...ds, [context]: d }));
      return;
    }
    if (!publicKey) return;
    let cancelled = false;
    setStatus("loading");
    readHub(context, publicKey)
      .then(({ card: d, info }) => {
        if (cancelled) return;
        setBaselines((b) => ({ ...b, [context]: d }));
        setDrafts((ds) => ({ ...ds, [context]: d }));
        setBadgesByCtx((m) => ({ ...m, [context]: info }));
        setStatus("idle");
      })
      .catch((e) => {
        if (cancelled) return;
        setStatus("idle");
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg === actions.noHubSessionError ? "no_session" : msg);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [context, account.id]);

  const dirtyContexts = Object.keys(drafts).filter((c) => {
    const eff = effectiveOf(c);
    return baselines[c] && eff && !sameDraft(eff, baselines[c]);
  });

  function update(patch: Partial<Draft>) {
    setDrafts((ds) => {
      // Editing a following context detaches it: materialize the default
      // values it was mirroring, then apply the edit on top.
      const base = following.has(context) ? asHubCard(context, ds[DEFAULT_CONTEXT]) : ds[context];
      return { ...ds, [context]: { ...base, ...patch } };
    });
    if (following.has(context)) {
      setFollowing((s) => {
        const n = new Set(s);
        n.delete(context);
        return n;
      });
    }
    if (status === "saved") setStatus("idle");
    if (error === "name_required") setError(null);
    setMissedHubs([]);
  }

  /** What is written for a card; a hub without `badges.hide` keeps whatever
   *  hidden list it has. */
  function toSave(d: Draft, withHidden: boolean): ProfileDraftFields {
    return {
      display_name: d.display_name.trim(),
      avatar: d.avatar,
      bio: trimToNull(d.bio),
      pronouns: trimToNull(d.pronouns),
      status_message: trimToNull(d.status_message),
      activities: trimToNull(d.activities),
      accent_color: d.accent_color,
      name_color: d.name_color,
      cover: d.cover,
      favorite_hubs: d.favorite_hubs,
      show_hubs: d.show_hubs,
      birthday: d.birthday || null,
      ...(withHidden ? { hidden_badges: d.hidden_badges } : {}),
    };
  }

  async function writeHub(id: string, d: Draft, hides: boolean) {
    await actions.updateMyProfileOnHub(id, toSave(d, hides));
    onHubProfileSaved?.(id);
    setBaselines((b) => ({ ...b, [id]: { ...d } }));
  }

  /** The hubs whose card could not be read at opening, asked once more: one
   *  that is back and held the old card gets the new one. Answers the names of
   *  those still silent. */
  async function saveToUnreadHubs(old: Draft | undefined, saved: Draft): Promise<string[]> {
    if (!publicKey || !isActive || onboarding) return [];
    const missed = [...awayHubs];
    for (const h of hubs) {
      const id = h.hub_id;
      if (baselines[id]) continue;
      try {
        const { card, info } = await readHub(id, publicKey);
        const follows = !!old && sameDraft(card, asHubCard(id, old, info));
        if (follows) await writeHub(id, asHubCard(id, saved, info), info.hides);
        else setBaselines((b) => ({ ...b, [id]: card }));
        setDrafts((ds) => ({ ...ds, [id]: card }));
        setBadgesByCtx((m) => ({ ...m, [id]: info }));
        if (follows) setFollowing((s) => new Set([...s, id]));
      } catch {
        missed.push(hubName(h));
      }
    }
    return missed;
  }

  /** Resolves true when everything was written; the reason is in `error` otherwise. */
  async function saveAll(): Promise<boolean> {
    setError(null);
    setMissedHubs([]);
    if (dirtyContexts.some((c) => !effectiveOf(c)?.display_name.trim())) {
      setError("name_required");
      return false;
    }
    setStatus("saving");
    const oldDefault = hasDefault ? baselines[DEFAULT_CONTEXT] : undefined;
    const failed: string[] = [];
    async function saveContext(c: string) {
      const d = effectiveOf(c)!;
      if (c === DEFAULT_CONTEXT) {
        actions.saveDefaultProfile(toSave(d, true), account.id);
        setHasDefault(true);
        setBaselines((b) => ({ ...b, [c]: { ...d } }));
        return;
      }
      // A hub that only mirrors the card for all hubs may have been given its
      // own on another device since this page opened: that one stays.
      if (following.has(c) && !sentBack.has(c) && publicKey) {
        const { card } = await readHub(c, publicKey);
        if (!sameDraft(card, baselines[c])) {
          setBaselines((b) => ({ ...b, [c]: card }));
          setDrafts((ds) => ({ ...ds, [c]: card }));
          if (!sameDraft(card, d)) setFollowing((s) => new Set([...s].filter((id) => id !== c)));
          return;
        }
      }
      await writeHub(c, d, !!badgesByCtx[c]?.hides);
      setSentBack((s) => new Set([...s].filter((id) => id !== c)));
    }
    try {
      // One hub that fails does not keep the change from the others.
      for (const c of dirtyContexts) {
        try {
          await saveContext(c);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          const why = msg === actions.noHubSessionError ? t("settings.profile.context.no_session") : hubErrorText(msg);
          const hub = hubs.find((h) => h.hub_id === c);
          failed.push(hub && c !== context ? `${hubName(hub)}: ${why}` : why);
        }
      }
      if (dirtyContexts.includes(DEFAULT_CONTEXT)) setMissedHubs(await saveToUnreadHubs(oldDefault, drafts[DEFAULT_CONTEXT]));
      if (failed.length > 0) {
        setStatus("idle");
        setError(failed.join("\n"));
        return false;
      }
      setStatus("saved");
      onboarding?.onSaved();
      return true;
    } catch (e) {
      setStatus("idle");
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

  function discardAll() {
    setDrafts((ds) => {
      const next = { ...ds };
      for (const c of Object.keys(baselines)) next[c] = { ...baselines[c] };
      return next;
    });
    const def = baselines[DEFAULT_CONTEXT];
    setSentBack(new Set());
    setFollowing(new Set(hubs.map((h) => h.hub_id).filter((id) => hasDefault && baselines[id] && sameDraft(baselines[id], asHubCard(id, def)))));
    setError(null);
  }

  // In settings the page's one Save notice sends this; the onboarding card
  // keeps its own Continue.
  useDraftSection(
    "profile-editor",
    onboarding ? 0 : dirtyContexts.length,
    async () => {
      const nameMissing = dirtyContexts.some((c) => !effectiveOf(c)?.display_name.trim());
      if (!(await saveAll())) {
        throw new Error(nameMissing ? t("settings.profile.save_name_required") : t("settings.profile.save_failed"));
      }
    },
    discardAll,
  );

  const crestDraft = useCrestDraft(crest, isActive && !onboarding);
  const hiddenBadges = useHiddenBadges(account.id);

  const defaultDraft = drafts[DEFAULT_CONTEXT];
  const hubName = (h: Hub) => h.hub_name || h.hub_url;
  // Hubs that keep their own card: not mirroring the default and, as far as
  // their loaded copy shows, different from it.
  const ownHubs = isDefault
    ? hubs.filter((h) => {
        const own = drafts[h.hub_id];
        return !following.has(h.hub_id) && own && defaultDraft && !sameDraft(own, asHubCard(h.hub_id, defaultDraft));
      })
    : contextHub && !isFollowing ? [contextHub] : [];
  const canFollowDefault = hasDefault || !!defaultDraft?.display_name.trim();

  // The shared card shows every hub's badges; a hub's card only its own.
  const cardHubs = isDefault ? hubs : contextHub ? [contextHub] : [];
  const cardHubBadges: CardHubBadge[] = cardHubs.flatMap((h) => {
    const info = badgesByCtx[h.hub_id];
    return (info?.badges ?? []).map((b) => ({
      id: b.id,
      text: `${b.icon ? `${b.icon} ` : ""}${b.label} · ${hubName(h)}`,
      hideable: info!.hides && !!b.id,
      program: programLabel(b),
    }));
  });
  // On a `badges.earned` hub the same award is also a portfolio certificate;
  // the card keeps the hub badge, the one with the server-side eye.
  const earnedKeys = new Set(
    cardHubs.flatMap((h) => {
      const info = badgesByCtx[h.hub_id];
      return info?.earned ? info.badges.map((b) => earnedBadgeKey(h.hub_id, b.label)) : [];
    }),
  );

  function backToAll() {
    setSentBack((s) => new Set([...s, ...ownHubs.map((h) => h.hub_id)]));
    setFollowing((s) => new Set([...s, ...ownHubs.map((h) => h.hub_id)]));
    if (status === "saved") setStatus("idle");
  }

  return (
    <div className="pc-section">
      {!onboarding && (
        <ProfileScopeBar
          context={context}
          onContext={setContext}
          hubs={hubs}
          canPickHub={isActive}
          dirtyContexts={dirtyContexts}
          ownHubs={ownHubs.map(hubName)}
          onBackToAll={isDefault || canFollowDefault ? backToAll : null}
          clean={clean}
          onCleanChange={setClean}
        />
      )}
      {!onboarding && !isActive && (
        <p className="muted" style={{ fontSize: "var(--text-sm)", marginBottom: 8 }}>
          {t("settings.profile.current_hub.active_only")}
        </p>
      )}

      {status === "loading" && <p className="muted">{t("settings.profile.context.loading")}</p>}
      {error === "no_session" && (
        <p className="muted" style={{ fontSize: "var(--text-sm)" }}>
          {t("settings.profile.context.no_session")}
        </p>
      )}
      {error === "name_required" && <p className="error-text">{t("settings.profile.save_name_required")}</p>}
      {error && error !== "no_session" && error !== "name_required" && <p className="error-text" style={{ whiteSpace: "pre-line" }}>{hubErrorText(error)}</p>}

      {missedHubs.length > 0 && (
        <p className="identity-warning-text" role="status">
          {t("settings.profile.hubs_missed", { count: missedHubs.length, hubs: missedHubs.join(", "), back: t("settings.profile.scope.back_to_all") })}
        </p>
      )}

      {draft && status !== "loading" && error !== "no_session" && (
        <>
          <ProfileCard
            accountId={account.id}
            draft={draft}
            update={update}
            clean={clean}
            onEditAvatar={() => setChoosingAvatar(true)}
            extras={
              onboarding
                ? undefined
                : {
                    hubs,
                    crest: crestDraft,
                    publicKey: isActive ? publicKey : null,
                    listCertifications: actions.listMyCertifications as (pubkey: string) => Promise<MyCertification[]>,
                    hiddenBadges: hiddenBadges.hidden,
                    onToggleBadge: hiddenBadges.toggle,
                    hubBadges: cardHubBadges,
                    earnedKeys,
                  }
            }
          />
          {choosingAvatar && (
            <div
              className="modal-overlay"
              onClick={() => setChoosingAvatar(false)}
              role="dialog"
              aria-modal="true"
              aria-label={t("profile.avatar_chooser.change_avatar")}
            >
              <div className="modal" style={{ maxWidth: 480, position: "relative" }} onClick={(e) => e.stopPropagation()}>
                <button
                  onClick={() => setChoosingAvatar(false)}
                  aria-label={t("modal.close")}
                  style={{ position: "absolute", top: 12, right: 12, background: "none", border: "none", cursor: "pointer", fontSize: 18, color: "var(--text-muted)" }}
                >
                  <CloseIcon size={13} />
                </button>
                <label className="settings-label" style={{ marginBottom: 8, display: "block" }}>
                  {t("profile.avatar_chooser.change_avatar")}
                </label>
                <AvatarChooser
                  value={draft.avatar}
                  fallbackName={draft.display_name}
                  onChange={(a) => {
                    update({ avatar: a });
                    setChoosingAvatar(false);
                  }}
                  onClear={() => update({ avatar: null })}
                />
              </div>
            </div>
          )}
          {onboarding && (
            <div className="settings-row" style={{ gap: "var(--space-2)", flexWrap: "wrap", alignItems: "center", marginTop: 14 }}>
              {/* Nothing changed: Continue just moves on, so the primary button is never dead. */}
              <button
                className="btn-primary"
                onClick={() => (dirtyContexts.length === 0 ? onboarding.onSkip() : void saveAll())}
                disabled={status === "saving"}
              >
                {t("onboarding.profile.continue")}
              </button>
              <button className="btn-ghost" onClick={onboarding.onSkip}>
                {t("onboarding.profile.skip")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
