import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { CompanyId } from "@/lib/company";

/* ============================================================
   QUERY KEYS
   ============================================================ */

export const keys = {
  inventory: ["inventory"] as const,
  warehouses: ["warehouses"] as const,
  sales: ["sales"] as const,
  returns: ["returns"] as const,
  damaged: ["damaged"] as const,
  products: ["products"] as const,
  categories: ["categories"] as const,
  connection: ["connection"] as const,
};

/* ============================================================
   COMMON QUERY OPTIONS
   ============================================================ */

const common = {
  staleTime: 15_000,
  retry: 1,
};

/* ============================================================
   INVENTORY
   ============================================================ */

export const useInventory = (
  companyId?: CompanyId,
) =>
  useQuery({
    queryKey: [...keys.inventory, companyId ?? "all"],
    queryFn: () => api.inventory(companyId),
    ...common,
  });

export const useInventorySummary = () =>
  useQuery({
    queryKey: [...keys.inventory, "dashboard-summary"],
    queryFn: api.inventorySummary,
    ...common,
  });

/* ============================================================
   WAREHOUSES
   ============================================================ */

export const useWarehouses = (
  companyId?: CompanyId,
) =>
  useQuery({
    queryKey: [...keys.warehouses, companyId ?? "all"],
    queryFn: () => api.warehouses(companyId),
    ...common,
    staleTime: 60_000,
  });

/* ============================================================
   SALES
   ============================================================ */

export const useSales = () =>
  useQuery({
    queryKey: keys.sales,
    queryFn: api.sales,
    ...common,
  });

// Read every warehouse (including inactive), with its company assignment.
export const useSalesReportWarehouses = () =>
  useQuery({
    queryKey: [...keys.warehouses, "sales-report-membership"],
    queryFn: api.salesReportWarehouses,
    ...common,
  });

// A lightweight, independently cached read for the sales report.
export const useBusinessInsightInventory = () =>
  useQuery({ queryKey: [...keys.inventory, "business-insight"], queryFn: api.businessInsightInventory, ...common });

export const useSalesReportCosts = () =>
  useQuery({
    queryKey: [...keys.inventory, "sales-report-costs"],
    queryFn: api.salesReportCosts,
    ...common,
  });

// Net report reads the same records as the return and transaction screens,
// but with lightweight, paginated projections and company-scoped expenses.
export const useSalesReportReturns = () =>
  useQuery({ queryKey: [...keys.returns, "sales-report"], queryFn: api.salesReportReturns, ...common });
export const useSalesReportDamages = () =>
  useQuery({ queryKey: [...keys.damaged, "sales-report"], queryFn: api.salesReportDamages, ...common });
export const useSalesReportExpenses = (companyId: CompanyId) =>
  useQuery({ queryKey: ["transactions", "sales-report-expenses", companyId],
    queryFn: () => api.salesReportExpenses(companyId), ...common });

/* ============================================================
   RETURNS
   ============================================================ */

export const useReturns = () =>
  useQuery({
    queryKey: keys.returns,
    queryFn: api.returns,
    ...common,
  });

/* ============================================================
   DAMAGED RETURNS
   ============================================================ */

export const useDamagedReturns = () =>
  useQuery({
    queryKey: keys.damaged,
    queryFn: api.damagedReturns,
    ...common,
  });

/* ============================================================
   PRODUCTS
   ============================================================ */

export const useProducts = () =>
  useQuery({
    queryKey: keys.products,
    queryFn: api.products,
    ...common,
  });

/* ============================================================
   CATEGORIES
   ============================================================ */

export const useCategories = () =>
  useQuery({
    queryKey: keys.categories,
    queryFn: api.categories,
    ...common,
    staleTime: 60_000,
  });

/* ============================================================
   REFRESH ALL
   ============================================================ */

/**
 * Refresh every connected query after a successful mutation.
 *
 * Important:
 * We return the Promise so mutations can wait until
 * the connected queries have been invalidated/refetched.
 */

export function useRefreshAll() {
  const qc = useQueryClient();

  return () =>
    Promise.all([
      qc.invalidateQueries({
        queryKey: keys.inventory,
      }),

      qc.invalidateQueries({
        queryKey: keys.warehouses,
      }),

      qc.invalidateQueries({
        queryKey: keys.sales,
      }),

      qc.invalidateQueries({
        queryKey: keys.returns,
      }),

      qc.invalidateQueries({
        queryKey: keys.damaged,
      }),

      qc.invalidateQueries({
        queryKey: keys.products,
      }),

      qc.invalidateQueries({
        queryKey: keys.categories,
      }),
    ]);
}

/* ============================================================
   API MUTATION
   ============================================================ */

export function useApiMutation<
  TArgs,
  TResult,
>(
  fn: (
    args: TArgs,
  ) => Promise<TResult>,
) {
  const refresh = useRefreshAll();

  return useMutation({
    mutationFn: fn,

    /*
     * IMPORTANT:
     * Do NOT use `void refresh()` here.
     *
     * Returning/awaiting the Promise makes React Query wait
     * for the refresh before considering the mutation completely
     * finished.
     */
    onSuccess: async () => {
      await refresh();
    },
  });
}
