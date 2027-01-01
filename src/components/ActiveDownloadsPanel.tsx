import { motion } from "framer-motion";
import { ChevronDown, ExternalLink } from "lucide-react";
import { useId, useState } from "react";
import type { DownloadJob, DownloadJobKind } from "../hooks/useDownloadJobs";
import { formatByteSize, useT, type Language } from "../i18n";

type ActiveDownloadsPanelProps = {
  jobs: DownloadJob[];
  language: Language;
  onOpenWindow: () => void;
};

const KIND_ICON: Record<DownloadJobKind, string> = {
  version: "download.png",
  modpack: "modpack_icon.png",
  mod: "mods.png",
  file: "file.png",
};

type Tt = ReturnType<typeof useT>;

function formatEta(tt: Tt, seconds: number): string {
  if (seconds < 60) return tt("app.downloads.etaSeconds", { n: Math.max(1, seconds) });
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return tt("app.downloads.etaMinutes", { n: minutes });
  return tt("app.downloads.etaHours", { h: Math.floor(minutes / 60), m: minutes % 60 });
}

function progressFacts(job: DownloadJob, tt: Tt, language: Language) {
  const detail = job.detail;
  const amount = !detail
    ? null
    : detail.unit === "bytes"
      ? tt("app.downloads.bytesOf", {
          done: formatByteSize(language, detail.current),
          total: formatByteSize(language, detail.total),
        })
      : tt("app.downloads.filesOf", { done: detail.current, total: detail.total });
  const rate = [
    job.bytesPerSecond && job.bytesPerSecond > 0
      ? tt("app.downloads.speed", { value: formatByteSize(language, job.bytesPerSecond) })
      : null,
    job.etaSeconds != null ? tt("app.downloads.eta", { time: formatEta(tt, job.etaSeconds) }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return { amount, rate };
}

function describeJob(job: DownloadJob, tt: Tt, language: Language) {
  const paused = job.status === "paused";
  const percent = job.percent == null ? null : Math.max(0, Math.min(100, Math.round(job.percent)));
  const kindLabel = tt(`app.downloads.kind.${job.kind}`);
  const statusLabel = paused
    ? tt("app.downloads.paused")
    : percent !== null
      ? kindLabel
      : `${kindLabel} · ${tt("app.downloads.preparing")}`;
  const facts = paused ? null : progressFacts(job, tt, language);
  return { percent, statusLabel, facts };
}

function DownloadBar({ job, percent }: { job: DownloadJob; percent: number | null }) {
  const paused = job.status === "paused";
  return (
    <div
      className="h-full w-full overflow-hidden rounded-full bg-white/10"
      role="progressbar"
      aria-label={job.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
    >
      <div
        className={`progress-fill h-full rounded-full ${
          percent === null ? "download-bar-indeterminate" : "w-full motion-safe:transition-transform duration-300 ease-out"
        } ${paused ? "opacity-40" : ""}`}
        style={{
          transform: percent === null ? undefined : `translateX(${percent - 100}%)`,
          animationPlayState: paused ? "paused" : undefined,
        }}
      />
    </div>
  );
}

export function DownloadJobCard({ job, language }: { job: DownloadJob; language: Language }) {
  const tt = useT(language);
  const { percent, statusLabel, facts } = describeJob(job, tt, language);

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, x: 28, scale: 0.97 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 24, scale: 0.97, transition: { duration: 0.18, ease: "easeIn" } }}
      transition={{ type: "spring", stiffness: 420, damping: 34, mass: 0.8 }}
      className="pointer-events-auto glass-panel flex shrink-0 flex-col gap-2.5 rounded-2xl px-3.5 py-3"
    >
      <div className="flex items-center gap-3">
        <div className="glass-control flex h-9 w-9 shrink-0 items-center justify-center">
          <img
            src={`/launcher-assets/${KIND_ICON[job.kind]}`}
            alt=""
            className="h-5 w-5 object-contain opacity-80"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.8125rem] font-semibold text-white/90" title={job.label}>
            {job.label}
          </p>
          <p className="mt-0.5 truncate text-xs text-white/50">{statusLabel}</p>
        </div>
        {percent !== null ? (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-white/85">
            {percent}%
          </span>
        ) : null}
      </div>
      <div className="h-1.5">
        <DownloadBar job={job} percent={percent} />
      </div>
      {facts && (facts.amount || facts.rate) ? (
        <div className="-mt-1 flex items-center justify-between gap-3 text-[0.6875rem] tabular-nums text-white/45">
          <span className="truncate">{facts.amount}</span>
          <span className="shrink-0">{facts.rate}</span>
        </div>
      ) : null}
    </motion.div>
  );
}

export function ActiveDownloadsPanel({ jobs, language, onOpenWindow }: ActiveDownloadsPanelProps) {
  const tt = useT(language);
  const [expanded, setExpanded] = useState(false);
  const queueId = useId();
  const toggleLabel = tt(expanded ? "app.downloads.collapseQueue" : "app.downloads.expandQueue");
  const job = jobs.find((item) => item.status === "running") ?? jobs[0];
  if (!job) return null;

  const { percent, statusLabel, facts } = describeJob(job, tt, language);
  const details = [facts?.amount, facts?.rate].filter(Boolean).join(" · ") || statusLabel;

  return (
    <footer
      className="-mb-2 mt-1 shrink-0 border-t border-white/10 text-xs"
      aria-label={tt("app.downloads.windowTitle")}
    >
      <div
        id={queueId}
        inert={!expanded}
        className={`grid motion-safe:transition-[grid-template-rows] duration-200 ease-out ${expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="grid max-h-[min(32vh,16rem)] gap-2 overflow-y-auto overscroll-contain p-2 lg:grid-cols-2">
            {jobs.map((item) => (
              <DownloadJobCard key={item.id} job={item} language={language} />
            ))}
          </div>
        </div>
      </div>
      <div className="flex h-8 items-stretch">
        <div className="relative flex min-w-0 flex-1 items-center gap-3 px-2 hover:bg-white/[0.04]">
          <img src={`/launcher-assets/${KIND_ICON[job.kind]}`} alt="" className="size-4 shrink-0 object-contain opacity-75" />
          <span className="max-w-[28%] truncate font-semibold text-white/90">{job.label}</span>
          {jobs.length > 1 ? (
            <span className="shrink-0 rounded bg-white/10 px-1.5 text-[0.6875rem] tabular-nums text-white/70">+{jobs.length - 1}</span>
          ) : null}
          <div className="h-1 min-w-8 flex-1">
            <DownloadBar job={job} percent={percent} />
          </div>
          {percent !== null ? <span className="shrink-0 font-semibold tabular-nums text-white/85">{percent}%</span> : null}
          <span className="max-w-[35%] truncate tabular-nums text-white/60">{details}</span>
          <button
            type="button"
            onClick={() => setExpanded((open) => !open)}
            aria-expanded={expanded}
            aria-controls={queueId}
            aria-label={toggleLabel}
            title={toggleLabel}
            className="shrink-0 text-white/70 after:absolute after:inset-0 focus-visible:after:outline focus-visible:after:outline-1 focus-visible:after:-outline-offset-1"
          >
            <ChevronDown aria-hidden="true" className={`size-4 motion-safe:transition-transform ${expanded ? "" : "rotate-180"}`} />
          </button>
        </div>
        <button
          type="button"
          onClick={onOpenWindow}
          className="flex w-9 shrink-0 items-center justify-center border-l border-white/10 text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1"
          title={tt("app.downloads.openWindow")}
          aria-label={tt("app.downloads.openWindow")}
        >
          <ExternalLink aria-hidden="true" className="size-4" />
        </button>
      </div>
    </footer>
  );
}
