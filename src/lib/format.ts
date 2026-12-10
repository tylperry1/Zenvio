/**
 * Formatting helpers used by both server components and the client design
 * system.
 *
 * They must not live in a `"use client"` module: a Server Component that
 * imports a function from one receives a client reference, and calling it
 * during render throws ("Attempted to call usd() from the server"). The design
 * system re-exports these so client code keeps one import site.
 */

export const usd = (cents: number) =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
