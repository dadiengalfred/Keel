import {
  type Balance,
  type Exposure,
  ExposureSchema,
  type LedgerEntry,
  type Portfolio,
  PortfolioSchema,
  StoredGridSchema,
} from "@keel/core";
import type { Sql } from "@repo/db";
import { z } from "zod";

const isoDate = z.union([z.date(), z.string()]).transform((v) => new Date(v).toISOString());

export const AnalysisRow = z.object({
  id: z.uuid(),
  owner: z.string(),
  user_id: z.uuid().nullable(),
  created_at: isoDate,
  params: StoredGridSchema,
  portfolio: PortfolioSchema,
  exposure: ExposureSchema,
  model: z.string(),
  hash: z.string(),
});
export type AnalysisRow = z.infer<typeof AnalysisRow>;

const AccountRow = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  analysis_id: z.uuid(),
  label: z.string(),
  created_at: isoDate,
  owner: z.string(),
  fill_state: z.string().nullable(),
});
export type AccountRow = z.infer<typeof AccountRow>;

const LedgerRow = z.object({
  id: z.coerce.number().int(),
  fill_id: z.uuid().nullable(),
  mint: z.string(),
  symbol: z.string(),
  decimals: z.number().int(),
  kind: z.enum(["opening", "debit", "credit"]),
  delta_raw: z.string().regex(/^-?\d+$/),
  created_at: isoDate,
});
export type LedgerRow = z.infer<typeof LedgerRow>;

const FillRow = z.object({
  id: z.uuid(),
  account_id: z.uuid(),
  idempotency_key: z.string(),
  candidate_id: z.string(),
  state: z.enum(["RECONCILED", "REJECTED", "FAILED"]),
  result: z.record(z.string(), z.unknown()),
  hash: z.string(),
  created_at: isoDate,
});
export type FillRow = z.infer<typeof FillRow>;

export interface NewAnalysis {
  owner: string;
  userId: string | null;
  params: z.infer<typeof StoredGridSchema>;
  portfolio: Portfolio;
  exposure: Exposure;
  model: string;
  hash: string;
}

export interface NewFill {
  accountId: string;
  idempotencyKey: string;
  candidateId: string;
  result: Record<string, unknown>;
  hash: string;
  entries: LedgerEntry[];
}

export type FillOutcome =
  | { status: "created" | "replayed"; fill: FillRow }
  | { status: "conflict"; fill: FillRow }
  | { status: "missing" };

/** What the app needs from storage; the Postgres store and test fakes both implement it. */
export interface KeelStoreLike {
  insertAnalysis(a: NewAnalysis): Promise<AnalysisRow>;
  recentAnalysis(owner: string, withinMs: number): Promise<AnalysisRow | null>;
  /** Newest analysis of a wallet, however old. */
  latestAnalysis(owner: string): Promise<AnalysisRow | null>;
  getAnalysis(id: string): Promise<AnalysisRow | null>;
  createPaperAccount(
    userId: string,
    analysisId: string,
    label: string,
    opening: Balance[],
  ): Promise<AccountRow>;
  listPaperAccounts(userId: string): Promise<AccountRow[]>;
  getPaperAccount(
    id: string,
    userId: string,
  ): Promise<{ account: AccountRow; ledger: LedgerRow[]; fill: FillRow | null } | null>;
  recordFill(userId: string, fill: NewFill): Promise<FillOutcome>;
}

type Json = Parameters<Sql["json"]>[0];
const json = (sql: Sql, value: unknown) => sql.json(value as Json);

export class KeelStore implements KeelStoreLike {
  readonly #sql: Sql;

  constructor(sql: Sql) {
    this.#sql = sql;
  }

  async insertAnalysis(a: NewAnalysis): Promise<AnalysisRow> {
    const sql = this.#sql;
    const rows = await sql`
      insert into keel_analyses (owner, user_id, params, portfolio, exposure, model, hash)
      values (${a.owner}, ${a.userId}, ${json(sql, a.params)}, ${json(sql, a.portfolio)},
              ${json(sql, a.exposure)}, ${a.model}, ${a.hash})
      returning *`;
    return AnalysisRow.parse(rows[0]);
  }

  async recentAnalysis(owner: string, withinMs: number): Promise<AnalysisRow | null> {
    const since = new Date(Date.now() - withinMs);
    const rows = await this.#sql`
      select * from keel_analyses where owner = ${owner} and created_at >= ${since}
      order by created_at desc limit 1`;
    return rows[0] ? AnalysisRow.parse(rows[0]) : null;
  }

  async latestAnalysis(owner: string): Promise<AnalysisRow | null> {
    const rows = await this.#sql`
      select * from keel_analyses where owner = ${owner} order by created_at desc limit 1`;
    return rows[0] ? AnalysisRow.parse(rows[0]) : null;
  }

  async getAnalysis(id: string): Promise<AnalysisRow | null> {
    const rows = await this.#sql`select * from keel_analyses where id = ${id}`;
    return rows[0] ? AnalysisRow.parse(rows[0]) : null;
  }

  async createPaperAccount(
    userId: string,
    analysisId: string,
    label: string,
    opening: Balance[],
  ): Promise<AccountRow> {
    return this.#sql.begin(async (tx) => {
      const [account] = await tx`
        insert into keel_paper_accounts (user_id, analysis_id, label)
        values (${userId}, ${analysisId}, ${label}) returning id`;
      const id = z.object({ id: z.uuid() }).parse(account).id;
      for (const b of opening) {
        await tx`
          insert into keel_paper_ledger (account_id, mint, symbol, decimals, kind, delta_raw)
          values (${id}, ${b.mint}, ${b.symbol}, ${b.decimals}, 'opening', ${b.raw.toString()})`;
      }
      const rows = await tx`
        select a.id, a.user_id, a.analysis_id, a.label, a.created_at, an.owner, f.state as fill_state
        from keel_paper_accounts a
        join keel_analyses an on an.id = a.analysis_id
        left join keel_paper_fills f on f.account_id = a.id
        where a.id = ${id}`;
      return AccountRow.parse(rows[0]);
    });
  }

  async listPaperAccounts(userId: string): Promise<AccountRow[]> {
    const sql = this.#sql;
    const rows = await sql`
        select a.id, a.user_id, a.analysis_id, a.label, a.created_at, an.owner, f.state as fill_state
        from keel_paper_accounts a
        join keel_analyses an on an.id = a.analysis_id
        left join keel_paper_fills f on f.account_id = a.id
        where a.user_id = ${userId} order by a.created_at desc limit 50`;
    return rows.map((r) => AccountRow.parse(r));
  }

  async getPaperAccount(id: string, userId: string) {
    const sql = this.#sql;
    const rows = await sql`
        select a.id, a.user_id, a.analysis_id, a.label, a.created_at, an.owner, f.state as fill_state
        from keel_paper_accounts a
        join keel_analyses an on an.id = a.analysis_id
        left join keel_paper_fills f on f.account_id = a.id
        where a.id = ${id} and a.user_id = ${userId}`;
    if (!rows[0]) return null;
    const account = AccountRow.parse(rows[0]);
    const ledger = await sql`
      select id, fill_id, mint, symbol, decimals, kind, delta_raw::text as delta_raw, created_at
      from keel_paper_ledger where account_id = ${id} order by id`;
    const fills = await sql`select * from keel_paper_fills where account_id = ${id}`;
    return {
      account,
      ledger: ledger.map((r) => LedgerRow.parse(r)),
      fill: fills[0] ? FillRow.parse(fills[0]) : null,
    };
  }

  async recordFill(userId: string, f: NewFill): Promise<FillOutcome> {
    return this.#sql.begin(async (tx) => {
      // Lock the account so concurrent submits serialize; the unique keys are the final guard.
      const owned = await tx`
        select id from keel_paper_accounts where id = ${f.accountId} and user_id = ${userId}
        for update`;
      if (!owned[0]) return { status: "missing" } as const;

      const byKey = await tx`
        select * from keel_paper_fills where idempotency_key = ${f.idempotencyKey}`;
      if (byKey[0]) {
        const fill = FillRow.parse(byKey[0]);
        return fill.account_id === f.accountId
          ? ({ status: "replayed", fill } as const)
          : ({ status: "conflict", fill } as const);
      }
      const existing = await tx`select * from keel_paper_fills where account_id = ${f.accountId}`;
      if (existing[0]) return { status: "conflict", fill: FillRow.parse(existing[0]) } as const;

      const [row] = await tx`
        insert into keel_paper_fills (account_id, idempotency_key, candidate_id, state, result, hash)
        values (${f.accountId}, ${f.idempotencyKey}, ${f.candidateId}, 'RECONCILED',
                ${tx.json(f.result as Json)}, ${f.hash})
        returning *`;
      const fill = FillRow.parse(row);
      for (const e of f.entries) {
        await tx`
          insert into keel_paper_ledger (account_id, fill_id, mint, symbol, decimals, kind, delta_raw)
          values (${f.accountId}, ${fill.id}, ${e.mint}, ${e.symbol}, ${e.decimals}, ${e.kind},
                  ${e.deltaRaw.toString()})`;
      }
      return { status: "created", fill } as const;
    });
  }
}
