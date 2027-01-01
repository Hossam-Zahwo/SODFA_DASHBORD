import { createFileRoute } from "@tanstack/react-router";
import { gatewayConfig, handleProductAdvisor } from "@/lib/productAdvisorServer";
export const Route = createFileRoute("/api/product-advisor")({
  server: {
    handlers: { POST: ({ request }) => handleProductAdvisor(request, gatewayConfig(request)) },
  },
});
