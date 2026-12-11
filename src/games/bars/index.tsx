// 酒吧轉盤 — pick one bar (2.06x … 66.00x); win it when the wheel stops on that
// bar. Every arc is drawn as wide as its chance; the wheel lands exactly on the
// server's resting point. The bet picker lives on the stage under the wheel.
import { useEffect, useMemo, useState } from "react";
import type { RoundResponse } from "../../../shared/api-types";
import {
  BARS_HOUSE_WEIGHT,
  BARS_OUT,
  BARS_RING,
  BARS_TOTAL,
  barsInfo,
} from "../../../shared/games/bars";
import type { BarsKey, BarsView } from "../../../shared/games/bars";
import {
  fmtMoney,
  GameScreen,
  haptic,
  payoutOf,
  useBet,
  useFullMotion,
  useRound,
} from "../../game-kit";
import { pegTick, whoosh } from "../_shared/audio";
import { ResultBadge } from "../_shared/ResultBadge";
import type { ResultInfo } from "../_shared/ResultBadge";
import { sleep, useAlive } from "../_shared/util";
import "../_shared/g3.css";
import "../wheel/wheel.css";
import { useWheelRig } from "../wheel/rig";
import { BAR_LABEL, BARS_BOUNDARIES, BarsWheel } from "./BarsWheel";
import "./bars.css";
import { t, useLocale } from '../../lib/i18n';

const pct = (w: number) => `${((w / BARS_TOTAL) * 100).toFixed(2)}%`;
const arcsOf = (o: string) => BARS_RING.filter((a) => a.outcome === o).length;

function Rules() {
  return (
    <div className="wheel-rules">
      <p>
        {t("先選一段倍率再開始。轉盤停在你選的那段就中，拿到那段的倍率；停在別段或灰色的莊家格都不算中。")}
      </p>
      <table>
        <thead>
          <tr>
            <th>{t("押")}</th>
            <td>{t("機率")}</td>
            <td>{t("段數")}</td>
          </tr>
        </thead>
        <tbody>
          {BARS_OUT.map((b) => (
            <tr key={b.key}>
              <th>
                <span className="bars-dot" data-bar={b.key} />
                {BAR_LABEL[b.key]}
              </th>
              <td>{pct(b.weight)}</td>
              <td>{t("{n} 段", { n: arcsOf(b.key) })}</td>
            </tr>
          ))}
          <tr>
            <th>
              <span className="bars-dot" data-bar="house" />
              {t("莊家格")}
            </th>
            <td>{pct(BARS_HOUSE_WEIGHT)}</td>
            <td>{t("{n} 段", { n: 2 })}</td>
          </tr>
        </tbody>
      </table>
      <p>
        {t("每一段都畫成和它的機率一樣寬，你看到的就是真實的機會。長期回報依押法在 98.88%–99.12% 之間。")}
      </p>
    </div>
  );
}

export default function BarsGame() {
  useLocale();
  const bet = useBet("bars");
  const round = useRound<BarsView>("bars");
  const full = useFullMotion();
  const alive = useAlive();
  const [pick, setPick] = useState<BarsKey>("x2");
  const [running, setRunning] = useState(false);
  const [landed, setLanded] = useState<number | null>(null);
  const [result, setResult] = useState<ResultInfo | null>(null);

  const rig = useWheelRig(
    useMemo(
      () => ({
        boundaries: BARS_BOUNDARIES,
        cruise: 560,
        spinUpMs: 450,
        minLandMs: 2400,
        drift: 4,
        flapMax: 24,
        flapReach: 3.4,
        onTick: (v: number) => {
          pegTick(Math.min(0.11, 0.05 + v / 9000), 0.92);
          haptic("selection");
        },
      }),
      [],
    ),
  );

  useEffect(() => {
    rig.idle(full && !running && landed === null);
  }, [rig, full, running, landed]);

  const choose = (k: BarsKey) => {
    if (running) return;
    haptic("selection");
    setPick(k);
    setLanded(null);
    setResult(null);
  };

  const play = async () => {
    if (running || !bet.valid) return;
    setRunning(true);
    setResult(null);
    setLanded(null);
    if (full) {
      whoosh(0.06);
      rig.spinUp();
    }
    let r: RoundResponse<BarsView>;
    try {
      r = await round.start({ pick });
    } catch {
      await rig.halt();
      if (alive.current) setRunning(false);
      return;
    }
    if (full) await rig.land(r.view.at);
    else rig.jump(r.view.at);
    if (!alive.current) return;
    const v = r.view;
    setLanded(v.arc);
    const where =
      v.landed === "house" ? t("停在莊家格") : t("停在 {bar}", { bar: BAR_LABEL[v.landed] });
    setResult({
      key: r.play.id,
      mult: v.mult,
      caption: v.win
        ? t("回購 {amount}", { amount: fmtMoney(r.card?.buyback ?? payoutOf(bet.amount, v.mult)) })
        : where,
    });
    await sleep(full ? 650 : 200);
    if (!alive.current) return;
    await round.finish(r);
    if (alive.current) setRunning(false);
  };

  const info = barsInfo(pick);
  const hub = result ? (
    <ResultBadge result={result} reduced={!full} />
  ) : (
    <div
      className="wheel-hub-idle bars-hub"
      data-dim={running ? "" : undefined}
    >
      <span className="wheel-hub-cap">{t("押")}</span>
      <span className="bars-hub-mult" data-bar={pick}>
        {BAR_LABEL[pick]}
      </span>
      <span className="bars-hub-pct">{t("機率 {pct}", { pct: pct(info.weight) })}</span>
    </div>
  );

  const stage = (
    <div className="g3-stage wheel-stage bars-stage">
      <BarsWheel
        rig={rig}
        pick={pick}
        landed={landed}
        hub={hub}
        still={!full}
      />
      <div className="bars-picks" role="radiogroup" aria-label={t("選一段倍率")}>
        {BARS_OUT.map((b) => {
          const hit =
            !!result && landed !== null && BARS_RING[landed].outcome === b.key;
          return (
            <button
              key={b.key}
              type="button"
              role="radio"
              aria-checked={pick === b.key}
              className="bars-pick"
              data-bar={b.key}
              data-hit={hit ? "" : undefined}
              data-press={running ? undefined : "soft"}
              disabled={running}
              onClick={() => choose(b.key)}
            >
              <span className="bars-pick-top">
                <span className="bars-dot" data-bar={b.key} />
                {BAR_LABEL[b.key]}
              </span>
              <span className="bars-pick-pct">
                {hit ? (pick === b.key ? t("中了") : t("停在這段")) : pct(b.weight)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <GameScreen
      gameId="bars"
      stage={stage}
      actions={[
        {
          label: t("開始"),
          onPress: () => void play(),
          disabled: running || !bet.valid,
          detail: t("押 {bar} · 中了回購 {amount}", { bar: BAR_LABEL[pick], amount: fmtMoney(payoutOf(bet.amount, info.mult)) }),
        },
      ]}
      roundActive={running}
      rules={<Rules />}
    />
  );
}
