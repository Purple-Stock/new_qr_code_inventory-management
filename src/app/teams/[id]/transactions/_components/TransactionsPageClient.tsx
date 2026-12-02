"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Info, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { useToast } from "@/components/ui/use-toast-simple";
import Link from "next/link";
import { Label } from "@/components/ui/label";
import { TeamLayout } from "@/components/shared/TeamLayout";
import { TablePager } from "@/components/shared/TablePager";
import { TutorialTour, type TourStep } from "@/components/TutorialTour";
import { useSortedPage } from "@/hooks/useSortedPage";
import { formatLocation } from "../_utils/getTransactionType";
import { downloadCsv, transactionsToCsv } from "../_utils/exportTransactionsCsv";
import { TransactionsList } from "./TransactionsList";
import { TransactionsSearch } from "./TransactionsSearch";
import type { CounterpartyTeamOption, TransactionWithDetails, Team } from "../_types";

interface TransactionsPageClientProps {
  transactions: TransactionWithDetails[];
  team: Team;
  initialSearchQuery?: string;
  initialCounterpartyTeamId?: string;
  initialInterTeamOnly?: boolean;
  counterpartyTeamOptions: CounterpartyTeamOption[];
  canDeleteTransactions: boolean;
}

export function TransactionsPageClient({
  transactions,
  team,
  initialSearchQuery = "",
  initialCounterpartyTeamId = "",
  initialInterTeamOnly = false,
  counterpartyTeamOptions,
  canDeleteTransactions,
}: TransactionsPageClientProps) {
  const router = useRouter();
  const { toast } = useToast();
  const { t } = useTranslation();
  const transactionGetters = useMemo(
    () => ({
      date: (transaction: TransactionWithDetails) => transaction.createdAt,
      type: (transaction: TransactionWithDetails) => transaction.transactionType,
      item: (transaction: TransactionWithDetails) => transaction.item?.name,
      quantity: (transaction: TransactionWithDetails) => transaction.quantity,
      location: (transaction: TransactionWithDetails) => formatLocation(transaction, t),
      notes: (transaction: TransactionWithDetails) => transaction.notes,
      user: (transaction: TransactionWithDetails) => transaction.user?.email,
    }),
    [t]
  );
  const { sort, onSort, setPage, sorted, paginated } = useSortedPage(transactions, transactionGetters);
  const [isTutorialOpen, setIsTutorialOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [counterpartyTeamId, setCounterpartyTeamId] = useState(initialCounterpartyTeamId);
  const [interTeamOnly, setInterTeamOnly] = useState(initialInterTeamOnly);
  const hasInitializedSearchEffect = useRef(false);
  const suppressNextSearchEffect = useRef(false);
  const teamId = team.id.toString();
  const tourSteps: TourStep[] = [
    { target: "tour-transactions-tutorial", title: t.transactions.tourTutorialTitle, description: t.transactions.tourTutorialDesc },
    { target: "tour-transactions-search", title: t.transactions.tourSearchTitle, description: t.transactions.tourSearchDesc },
    { target: "tour-transactions-stockin", title: t.transactions.tourQuickActionTitle, description: t.transactions.tourQuickActionDesc },
    { target: "tour-transactions-list", title: t.transactions.tourListTitle, description: t.transactions.tourListDesc },
    { target: "tour-sidebar", title: t.transactions.tourSidebarTitle, description: t.transactions.tourSidebarDesc },
  ];

  const handleRefresh = () => {
    router.refresh();
  };

  const handleExportCsv = () => {
    if (sorted.length === 0) {
      toast({ variant: "destructive", title: t.transactions.exportNoTransactions, description: "" });
      return;
    }

    const csv = transactionsToCsv(
      sorted,
      {
        date: t.transactions.date,
        type: t.transactions.type,
        item: t.transactions.item,
        quantity: t.transactions.quantity,
        notes: t.transactions.notes,
      },
      {
        stock_in: t.transactions.stockIn,
        stock_out: t.transactions.stockOut,
        adjust: t.transactions.adjust,
        move: t.transactions.move,
        count: t.transactions.count,
      }
    );
    const slug = team.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "transactions";
    const date = new Date().toISOString().slice(0, 10);
    downloadCsv(csv, `transactions-${slug}-${date}.csv`);
    toast({ variant: "success", title: t.transactions.exportSuccess, description: "" });
  };

  useEffect(() => {
    suppressNextSearchEffect.current = true;
    setSearchQuery(initialSearchQuery);
    setCounterpartyTeamId(initialCounterpartyTeamId);
    setInterTeamOnly(initialInterTeamOnly);
  }, [initialSearchQuery, initialCounterpartyTeamId, initialInterTeamOnly]);

  useEffect(() => {
    if (!hasInitializedSearchEffect.current) {
      hasInitializedSearchEffect.current = true;
      return;
    }
    if (suppressNextSearchEffect.current) {
      suppressNextSearchEffect.current = false;
      return;
    }

    const timeoutId = setTimeout(() => {
      const params = new URLSearchParams();
      if (searchQuery) {
        params.set("search", searchQuery);
      }
      if (counterpartyTeamId) {
        params.set("counterpartyTeamId", counterpartyTeamId);
      }
      if (interTeamOnly) {
        params.set("interTeamOnly", "1");
      }
      params.set("page", "1");
      router.push(`/teams/${teamId}/transactions?${params.toString()}`);
    }, 300);

    return () => clearTimeout(timeoutId);
  }, [searchQuery, counterpartyTeamId, interTeamOnly, router, teamId]);

  useEffect(() => {
    setPage(1);
  }, [transactions, setPage]);

  return (
    <TeamLayout team={team} activeMenuItem="transactions">
      {/* Header */}
      <div className="mb-4 sm:mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium leading-[1.15] text-ink mb-1 sm:mb-2">
            {t.transactions.title}
          </h1>
          <p className="text-sm sm:text-base text-ink-2">{t.transactions.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 sm:gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={handleExportCsv}
            data-tour="tour-transactions-export"
            className="border-hairline text-ink-2 hover:bg-raised h-10 sm:h-11 text-xs sm:text-sm touch-manipulation min-h-[40px] sm:min-h-0"
          >
            <Download className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
            <span className="hidden sm:inline">{t.transactions.exportCsv}</span>
            <span className="sm:hidden">{t.transactions.exportCsvShort}</span>
          </Button>
          <Button
            variant="outline"
            onClick={() => setIsTutorialOpen(true)}
            data-tour="tour-transactions-tutorial"
            className="border-hairline text-ink-2 hover:bg-raised h-10 sm:h-11 text-xs sm:text-sm touch-manipulation min-h-[40px] sm:min-h-0"
          >
            <Info className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
            {t.common.tutorial}
          </Button>
          <Link href={`/teams/${teamId}/stock-in`} data-tour="tour-transactions-stockin">
            <Button className="text-xs sm:text-sm touch-manipulation min-h-[40px] sm:min-h-0">
              <Plus className="h-3 w-3 sm:h-4 sm:w-4 mr-1 sm:mr-2" />
              {t.transactions.stockIn}
            </Button>
          </Link>
        </div>
      </div>

      {/* Search Bar */}
      <div className="mb-4 sm:mb-6" data-tour="tour-transactions-search">
        <TransactionsSearch
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          placeholder={t.transactions.searchPlaceholder}
        />
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="counterpartyTeamFilter" className="text-xs text-ink-2">
              {t.transactions.counterpartyTeamFilter}
            </Label>
            <select
              id="counterpartyTeamFilter"
              className="mt-1 h-10 w-full rounded-md border border-hairline bg-white px-3 text-sm"
              value={counterpartyTeamId}
              onChange={(e) => setCounterpartyTeamId(e.target.value)}
            >
              <option value="">{t.transactions.allCounterpartyTeams}</option>
              {counterpartyTeamOptions.map((option) => (
                <option key={option.id} value={option.id.toString()}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <label className="mt-6 flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={interTeamOnly}
              onChange={(e) => setInterTeamOnly(e.target.checked)}
            />
            {t.transactions.interTeamOnly}
          </label>
        </div>
      </div>

      {/* Transactions List */}
      <div data-tour="tour-transactions-list">
        <TransactionsList
          transactions={paginated.items}
          teamId={team.id}
          sortKey={sort?.key}
          sortDirection={sort?.direction}
          onSort={onSort}
          onDelete={handleRefresh}
          canDeleteTransactions={canDeleteTransactions}
          onSearchByTransferGroup={(transferGroupId) => {
            setSearchQuery(transferGroupId);
          }}
        />
      </div>
      <TablePager
        currentPage={paginated.currentPage}
        totalPages={paginated.totalPages}
        onPageChange={setPage}
        backLabel={t.common.back}
        nextLabel={t.common.next}
        pageLabel={t.common.page}
        ofLabel={t.common.of}
      />
      <TutorialTour
        isOpen={isTutorialOpen}
        onClose={() => setIsTutorialOpen(false)}
        steps={tourSteps}
      />
    </TeamLayout>
  );
}
