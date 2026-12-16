import { get, set } from "idb-keyval";
import { validate, download } from "./board";

const KEY = "ggb:custom-templates:v1";
export const TEMPLATE_CATEGORIES = ["全部", "函数与微积分", "平面几何", "解析几何", "立体几何", "我的模板"];
export const BUILTIN_TEMPLATES = [
  ["parabola", "二次函数动参数", "函数与微积分", "通过滑块探索抛物线", "graphing"],
  ["trig", "三角函数振幅周期", "函数与微积分", "观察振幅与周期变化", "graphing"],
  ["tangent", "切线与导数动态演示", "函数与微积分", "拖动切点观察切线", "graphing"],
  ["area", "定积分曲边梯形面积", "函数与微积分", "探索积分区间与面积", "graphing"],
  ["circle", "单位圆与动点", "平面几何", "观察圆上的动点", "geometry"],
  ["triangle", "三角形动态构造", "平面几何", "拖动顶点探索三角形", "geometry"],
  ["ellipse", "椭圆焦点与动点轨迹", "解析几何", "探索椭圆和焦点", "graphing"],
  ["solid", "空间正方体模型", "立体几何", "观察空间正方体", "3d"],
  ["cone", "空间圆锥模型", "立体几何", "观察空间圆锥", "3d"],
].map(([id, name, category, desc, mode]) => ({ id, name, category, desc, mode, kind: "builtin", templateKey: id }));
const read = async () => (await get(KEY)) || [];
export async function listCustomTemplates() {
  return (await read()).slice().sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt);
}
export async function saveCustomTemplate({ name, category, desc = "", b64, mode = "graphing" }) {
  if (typeof b64 !== "string" || b64.length > 4.5 * 1024 * 1024) throw Error("模板超过 4.5 MB。");
  validate(b64);
  if (!name?.trim()) throw Error("请输入模板名称。");
  const now = Date.now();
  const record = { id: crypto.randomUUID(), name: name.trim(), category: category || "平面几何", desc, kind: "custom", b64, mode, pinned: false, createdAt: now, updatedAt: now };
  await set(KEY, [...await read(), record]);
  return record;
}
export async function importGgbTemplateFile(file, { name, category } = {}) {
  if (!file || !/\.ggb$/i.test(file.name)) throw Error("请选择 .ggb 文件。");
  if (file.size > 3.5 * 1024 * 1024) throw Error("文件超过 3.5 MB。");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(binary);
  validate(b64);
  return saveCustomTemplate({ name: name || file.name.replace(/\.ggb$/i, ""), category, b64 });
}
export async function updateCustomTemplate(id, patch) {
  const list = await read();
  const index = list.findIndex((item) => item.id === id);
  if (index < 0) throw Error("模板不存在。");
  const changes = {};
  for (const key of ["name", "category", "pinned"]) if (key in patch) changes[key] = patch[key];
  if ("name" in changes && !changes.name?.trim()) throw Error("请输入模板名称。");
  list[index] = { ...list[index], ...changes, updatedAt: Date.now() };
  await set(KEY, list);
  return list[index];
}
export async function deleteCustomTemplate(id) { await set(KEY, (await read()).filter((item) => item.id !== id)); }
export function exportCustomTemplate(tpl) { download(tpl.b64, tpl.name + ".ggb"); }
