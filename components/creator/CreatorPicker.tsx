import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { ArrowRight, Layers, Loader2, Plus, RefreshCw } from "lucide-react";
import {
  ApiClientError,
  fetchJson,
  isAuthenticationError,
} from "lib/api-client";
import { useI18n } from "lib/i18n";
import account from "components/account/Account.module.css";
import css from "./CreatorPicker.module.css";

interface CreatorItem {
  id: string;
  slug: string;
  name: string;
  owner_id: string;
  logo_url?: string | null;
}

interface Studio extends CreatorItem {
  is_publisher: boolean;
}
interface Outlet extends CreatorItem {
  status?: "DRAFT" | "PUBLISHED";
}

function CreatorLogo({ item }: { item: CreatorItem }) {
  const [failed, setFailed] = useState<string | null>(null);
  const src = item.logo_url;
  return (
    <span className={css.logo} aria-hidden="true">
      {src && src !== failed ? (
        // Creator logos can be hosted outside the Next image allowlist.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(src)}
        />
      ) : (
        Array.from(item.name.trim())[0]?.toUpperCase()
      )}
    </span>
  );
}

type Kind = "studios" | "stores";

function itemHref(kind: Kind, slug: string) {
  return kind === "studios" ? `/studio/${slug}` : `/store/${slug}/manage`;
}

function CreatorList({
  kind,
  items,
  userId,
}: {
  kind: Kind;
  items: (Studio | Outlet)[];
  userId?: string;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState("all");
  const studios = kind === "studios";

  function getGroups() {
    if (studios) {
      const owned = items.filter((item) => item.owner_id === userId);
      const memberships = items.filter((item) => item.owner_id !== userId);
      return [
        {
          id: "all",
          label: t("All roles ({count})", { count: items.length }),
          items,
        },
        {
          id: "owner",
          label: t("Owner ({count})", { count: owned.length }),
          items: owned,
        },
        {
          id: "member",
          label: t("Member ({count})", { count: memberships.length }),
          items: memberships,
        },
      ];
    }
    const published = items.filter(
      (item) => "status" in item && item.status === "PUBLISHED",
    );
    const drafts = items.filter(
      (item) => "status" in item && item.status === "DRAFT",
    );
    return [
      { id: "all", label: t("All ({count})", { count: items.length }), items },
      {
        id: "published",
        label: t("Published ({count})", { count: published.length }),
        items: published,
      },
      {
        id: "draft",
        label: t("Drafts ({count})", { count: drafts.length }),
        items: drafts,
      },
    ];
  }
  const groups = getGroups();
  const canFilter =
    (!studios || !!userId) && groups.every((group) => group.items.length > 0);
  const active = canFilter
    ? (groups.find((group) => group.id === filter) ?? groups[0])
    : groups[0];

  return (
    <>
      {canFilter && (
        <div
          role="group"
          aria-label={studios ? t("Filter by role") : t("Filter by status")}
          className={css.filters}
        >
          {groups.map((group) => (
            <button
              type="button"
              key={group.id}
              aria-pressed={active.id === group.id}
              onClick={() => setFilter(group.id)}
            >
              {group.label}
            </button>
          ))}
        </div>
      )}
      <ul className={css.list} key={active.id}>
        {active.items.map((item) => (
          <li key={item.id}>
            <Link className={css.row} href={itemHref(kind, item.slug)}>
              <CreatorLogo item={item} />
              <span className={css.name}>{item.name}</span>
              <span className={css.meta}>
                {userId && (
                  <span className={css.role}>
                    {item.owner_id === userId ? t("Owner") : t("Member")}
                  </span>
                )}
                {"is_publisher" in item && item.is_publisher && (
                  <span className={css.publisher}>
                    <Layers size={15} aria-hidden="true" />
                    {t("Publisher")}
                  </span>
                )}
                {"status" in item && item.status && (
                  <span className={css.status} data-status={item.status}>
                    {item.status === "PUBLISHED" ? t("Published") : t("Draft")}
                  </span>
                )}
              </span>
              <span className={css.manage}>
                <span>{studios ? t("Open Studio") : t("Manage")}</span>
                <ArrowRight size={18} aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function CreatorPicker({ kind }: { kind: Kind }) {
  const router = useRouter();
  const { t } = useI18n();
  const studios = kind === "studios";
  const { data, isLoading, error, mutate } = useSWR<{
    studios?: Studio[];
    stores?: Outlet[];
  }>(`/api/v1/${kind}`, fetchJson, { shouldRetryOnError: false });

  const { data: currentUser } = useSWR<{ id: string }>(
    "/api/v1/user",
    fetchJson,
    {
      shouldRetryOnError: false,
    },
  );

  const items = data?.[kind];
  // Studios also return 403 for anonymous requests. Keep the Outlet picker's 401-only redirect.
  const needsLogin = studios
    ? isAuthenticationError(error)
    : error instanceof ApiClientError && error.status === 401;
  const createHref = studios ? "/onboarding/create" : "/store/new";

  useEffect(() => {
    if (isLoading) return;
    if (needsLogin) {
      router.replace(`/login?callbackUrl=${encodeURIComponent(router.asPath)}`);
      return;
    }
    if (error || !items) return;
    if (items.length === 0) {
      router.replace(createHref);
    } else if (items.length === 1) {
      router.replace(itemHref(kind, items[0].slug));
    }
  }, [isLoading, error, needsLogin, items, createHref, kind, router]);

  const redirecting = needsLogin || (!error && items && items.length <= 1);

  return (
    <div className={`${account.panel} ${css.page}`}>
      <header className={`${account.masthead} ${css.heading}`}>
        <h1>{studios ? t("My Studios") : t("My Outlets")}</h1>
        {!error && items && items.length > 1 && (
          <Link
            href={studios ? createHref : "/store/new?new=1"}
            className={css.create}
          >
            <Plus size={18} aria-hidden="true" />
            <span>{studios ? t("New Studio") : t("New Outlet")}</span>
          </Link>
        )}
      </header>
      {isLoading || redirecting ? (
        <div role="status" className={css.loading}>
          <Loader2
            size={18}
            aria-hidden="true"
            className="motion-safe:animate-spin"
          />
          {t("Loading…")}
        </div>
      ) : error || !items ? (
        <div role="alert" className={account.empty}>
          <p>
            {studios
              ? t("We couldn't load your Studios.")
              : t("We couldn't load your Outlets. Your work is safe.")}
          </p>
          <button
            type="button"
            onClick={() => void mutate()}
            className={`${account.secondary} gap-2`}
          >
            <RefreshCw size={16} aria-hidden="true" /> {t("Try again")}
          </button>
        </div>
      ) : (
        <CreatorList kind={kind} items={items} userId={currentUser?.id} />
      )}
    </div>
  );
}
