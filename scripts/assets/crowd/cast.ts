/** The fourteen people the crowd is made of. Body and head come from different avatars where that helps: heads share one layout, so any face fits. */
import type { Family } from "./rocketbox.ts";
export type Cut = "zip" | "hoodie" | "jacket" | "coat" | "puffer" | "knit" | "shirt" | "work";
export type Member = {
  id: string; family: Family; body: string;
  /** Pieces of the body picture, largest first, that show clothing worn underneath. */ inner: number[];
  /** Avatar the head shape comes from, and the picture on it. */ head: string; face: string;
  cut: Cut; hat: "beanie" | "cap" | null; /** Extra thickness of the outer layer, metres. */ thick: number;
  /** Other pictures that fit this head shape. */ others: string[];
};
export const CAST: Member[] = [
  { id: "zip", family: "man", body: "Male_Adult_04", inner: [12], head: "Male_Adult_04", face: "a04", cut: "zip", hat: "beanie", thick: 0.006, others: ["a12"] },
  { id: "hoodie", family: "man", body: "Male_Adult_20", inner: [10], head: "Male_Adult_20", face: "a20", cut: "hoodie", hat: "beanie", thick: 0.008, others: ["b05", "a16"] },
  { id: "jacket", family: "man", body: "Male_Adult_12", inner: [10], head: "Male_Adult_12", face: "a12", cut: "jacket", hat: "cap", thick: 0.014, others: ["b05", "a08"] },
  { id: "hood", family: "man", body: "Male_Adult_18", inner: [], head: "Male_Adult_11", face: "a11", cut: "hoodie", hat: null, thick: 0.01, others: ["a20", "p07"] },
  { id: "shirt", family: "man", body: "Male_Adult_16", inner: [], head: "Male_Adult_16", face: "a16", cut: "shirt", hat: "beanie", thick: 0.004, others: ["a20", "p07"] },
  { id: "coat", family: "man", body: "Medical_Male_01", inner: [11], head: "Medical_Male_01", face: "m01", cut: "coat", hat: "beanie", thick: 0.014, others: ["a01"] },
  { id: "work", family: "man", body: "Wood_Male_01", inner: [10], head: "Business_Male_05", face: "b05", cut: "work", hat: "cap", thick: 0.02, others: ["p07", "a08"] },
  { id: "puffer", family: "man", body: "Male_Adult_02", inner: [], head: "Business_Male_04", face: "b04", cut: "puffer", hat: "beanie", thick: 0.03, others: [] },
  { id: "polo", family: "woman", body: "Female_Adult_01", inner: [6, 7, 14], head: "Female_Adult_01", face: "w01", cut: "shirt", hat: "beanie", thick: 0.004, others: [] },
  { id: "blazer", family: "woman", body: "Female_Adult_05", inner: [7, 14, 15], head: "Female_Adult_05", face: "w05", cut: "coat", hat: "beanie", thick: 0.016, others: [] },
  { id: "long", family: "woman", body: "Female_Adult_09", inner: [10, 12], head: "Female_Adult_09", face: "w01", cut: "puffer", hat: null, thick: 0.022, others: [] },
  { id: "belted", family: "woman", body: "Female_Adult_14", inner: [], head: "Female_Adult_14", face: "w05", cut: "coat", hat: "beanie", thick: 0.012, others: [] },
  { id: "boy", family: "child", body: "Male_Child_01", inner: [], head: "Male_Child_01", face: "a11", cut: "hoodie", hat: "beanie", thick: 0.012, others: ["a16", "a20"] },
  { id: "girl", family: "child", body: "Female_Child_01", inner: [5, 6], head: "Female_Child_01", face: "w01", cut: "shirt", hat: "beanie", thick: 0.01, others: [] },
];
