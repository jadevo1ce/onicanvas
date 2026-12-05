// ONI-Canvas 配方导出 mod (v1.1)。
// 导出到 ~/oni-canvas-dump/ （Mono 在 macOS 把 SpecialFolder.Personal 映射为 HOME）：
//   buildings.json — 建筑：ElementConverter + EnergyGenerator 的物质输入/输出速率 + 耗电/发电
//   critters.json  — 小动物食谱：吃什么、产出什么、转化率
// 钩子：建筑在 GeneratedBuildings.LoadGeneratedBuildings 后即可；小动物需万物就绪，放到 MainMenu.OnSpawn。

using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using HarmonyLib;
using KMod;
using Newtonsoft.Json;
using UnityEngine;

namespace OniCanvasDumper
{
    public class RecipeDumperMod : UserMod2
    {
        public override void OnLoad(Harmony harmony)
        {
            base.OnLoad(harmony);
            harmony.PatchAll(Assembly.GetExecutingAssembly());
            Debug.Log("[ONI-Canvas] RecipeDumper mod loaded.");
        }
    }

    internal static class DumpState
    {
        private static bool buildingsDone;
        private static bool crittersDone;
        private static bool specialCrittersDone;

        public static void AttemptBuildings(string from)
        {
            if (buildingsDone) return;
            try { if (Dumper.TryDumpBuildings(from)) buildingsDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] buildings dump failed (" + from + "): " + e); }
        }

        public static void AttemptCritters(string from)
        {
            if (crittersDone) return;
            try { if (Dumper.TryDumpCritters(from)) crittersDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] critters dump failed (" + from + "): " + e); }
        }

        public static void AttemptSpecialCritters(string from)
        {
            if (specialCrittersDone) return;
            try { if (Dumper.TryDumpSpecialCritters(from)) specialCrittersDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] special critters dump failed (" + from + "): " + e); }
        }

        private static bool elementsDone;
        public static void AttemptElements(string from)
        {
            if (elementsDone) return;
            try { if (Dumper.TryDumpElements(from)) elementsDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] elements dump failed (" + from + "): " + e); }
        }

        private static bool plantsDone;
        public static void AttemptPlants(string from)
        {
            if (plantsDone) return;
            try { if (Dumper.TryDumpPlants(from)) plantsDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] plants dump failed (" + from + "): " + e); }
        }

        private static bool complexDone;
        public static void AttemptComplexRecipes(string from)
        {
            if (complexDone) return;
            try { if (Dumper.TryDumpComplexRecipes(from)) complexDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] complex recipes dump failed (" + from + "): " + e); }
        }

        private static bool iconsDone;
        public static void AttemptIcons(string from)
        {
            if (iconsDone) return;
            try { if (Dumper.TryDumpIcons(from)) iconsDone = true; }
            catch (Exception e) { Debug.LogError("[ONI-Canvas] icons dump failed (" + from + "): " + e); }
        }

        private static bool entitiesDone;
        public static void AttemptEntities(string from)
        {
            if (entitiesDone) return;
            try
            {
                bool f = Dumper.TryDumpFoods(from);
                bool g = Dumper.TryDumpGeysers(from);
                bool e = Dumper.TryDumpEquipment(from);
                bool d = Dumper.TryDumpDiseases(from);
                bool m = Dumper.TryDumpMaterialClasses(from);
                bool r = Dumper.TryDumpRooms(from);
                bool p = Dumper.TryDumpDuplicant(from);
                bool n = Dumper.TryDumpPrefabNames(from);
                if (f && g && e && d && m && r && p && n) entitiesDone = true;
            }
            catch (Exception ex) { Debug.LogError("[ONI-Canvas] entities dump failed (" + from + "): " + ex); }
        }
    }

    // 注意：不在 LoadGeneratedBuildings 时 dump 建筑——那时 build 菜单 PLANORDER 还没建好，
    // buildCategory 会解析不出(电力/信号/通风等整类缺失)。建筑统一在 MainMenu.OnSpawn dump(PLANORDER 已就绪)。

    [HarmonyPatch(typeof(MainMenu), "OnSpawn")]
    public static class MainMenu_Patch
    {
        public static void Postfix()
        {
            DumpState.AttemptBuildings("MainMenu.OnSpawn");
            DumpState.AttemptCritters("MainMenu.OnSpawn");
            DumpState.AttemptSpecialCritters("MainMenu.OnSpawn");
            DumpState.AttemptElements("MainMenu.OnSpawn");
            DumpState.AttemptPlants("MainMenu.OnSpawn");
            DumpState.AttemptComplexRecipes("MainMenu.OnSpawn");
            DumpState.AttemptEntities("MainMenu.OnSpawn");
            DumpState.AttemptIcons("MainMenu.OnSpawn");
        }
    }

    public static class Dumper
    {
        private static string OutDir()
        {
            string dir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.Personal),
                "oni-canvas-dump");
            Directory.CreateDirectory(dir);
            return dir;
        }

        // ---- 建筑 ----
        public static bool TryDumpBuildings(string from)
        {
            var defs = Assets.BuildingDefs;
            if (defs == null || defs.Count == 0)
            {
                Debug.Log($"[ONI-Canvas] {from}: BuildingDefs not ready, will retry.");
                return false;
            }

            var result = new List<Dictionary<string, object>>();
            foreach (var def in defs)
            {
                try
                {
                    var entry = DumpBuilding(def);
                    if (entry != null) result.Add(entry);
                }
                catch (Exception e)
                {
                    Debug.LogWarning($"[ONI-Canvas] building skipped ({def?.PrefabID}): {e.Message}");
                }
            }

            File.WriteAllText(Path.Combine(OutDir(), "buildings.json"),
                JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} producer buildings (from {from}) → {OutDir()}/buildings.json");
            return true;
        }

        private static Dictionary<string, object> DumpBuilding(BuildingDef def)
        {
            if (def == null || def.Deprecated || def.DebugOnly) return null; // 跳过弃用/调试(codex 也跳)
            GameObject go = def.BuildingComplete;
            if (go == null) return null;

            var converters = new List<object>();

            // 1) ElementConverter（精炼/制氧等）
            foreach (var conv in go.GetComponents<ElementConverter>())
            {
                var inputs = new List<object>();
                if (conv.consumedElements != null)
                    foreach (var ce in conv.consumedElements)
                        inputs.Add(Port(ce.Tag.Name, ce.MassConsumptionRate * 1000f));

                var outputs = new List<object>();
                if (conv.outputElements != null)
                    foreach (var oe in conv.outputElements)
                        outputs.Add(Port(oe.elementHash.ToString(), oe.massGenerationRate * 1000f, oe.storeOutput));

                converters.Add(new Dictionary<string, object>
                {
                    { "source", "ElementConverter" },
                    { "inputIsCategory", conv.inputIsCategory }, // true=吃某类元素(脱盐器类),需按元素展开
                    { "inputs", inputs },
                    { "outputs", outputs },
                });
            }

            // 2) EnergyGenerator（发电机的燃料输入 + 副产物输出）
            foreach (var gen in go.GetComponents<EnergyGenerator>())
            {
                var f = gen.formula;
                var inputs = new List<object>();
                if (f.inputs != null)
                    foreach (var inp in f.inputs)
                        inputs.Add(Port(inp.tag.Name, inp.consumptionRate * 1000f));

                var outputs = new List<object>();
                if (f.outputs != null)
                    foreach (var outp in f.outputs)
                        outputs.Add(Port(outp.element.ToString(), outp.creationRate * 1000f, outp.store));

                converters.Add(new Dictionary<string, object>
                {
                    { "source", "EnergyGenerator" },
                    { "inputs", inputs },
                    { "outputs", outputs },
                });
            }

            // 3) 离散/被动转化（游戏 codex 也纳入这些）：厕所/洗手台/吸收器
            foreach (var toilet in go.GetComponents<FlushToilet>())
                converters.Add(new Dictionary<string, object>
                {
                    { "source", "FlushToilet" },
                    { "continuous", false },
                    { "inputs", new List<object> { Port("Water", toilet.massConsumedPerUse * 1000f) } },
                    { "outputs", new List<object> { Port("DirtyWater", toilet.massEmittedPerUse * 1000f) } },
                });

            foreach (var hs in go.GetComponents<HandSanitizer>())
            {
                var hsIn = new List<object> { Port(hs.consumedElement.ToString(), hs.massConsumedPerUse * 1000f) };
                var hsOut = new List<object>();
                if (hs.outputElement != SimHashes.Vacuum)
                    hsOut.Add(Port(hs.outputElement.ToString(), hs.massConsumedPerUse * 1000f));
                converters.Add(new Dictionary<string, object>
                {
                    { "source", "HandSanitizer" },
                    { "continuous", false },
                    { "inputs", hsIn },
                    { "outputs", hsOut },
                });
            }

            foreach (var ec in go.GetComponents<ElementConsumer>())
            {
                if (ec.storeOnConsume) continue;
                if (ec.elementToConsume == SimHashes.Vacuum || ec.elementToConsume == SimHashes.Void) continue;
                converters.Add(new Dictionary<string, object>
                {
                    { "source", "ElementConsumer" },
                    { "inputs", new List<object> { Port(ec.elementToConsume.ToString(), ec.consumptionRate * 1000f) } },
                    { "outputs", new List<object>() },
                });
            }

            // 收录范围 = 游戏 codex 的建筑集：在 build 菜单(PLANORDER)里的全部建筑
            string buildCat = BuildCategoryOf(def.PrefabID);
            bool isProducer = converters.Count > 0 || def.GeneratorWattageRating > 0f || def.EnergyConsumptionWhenActive > 0f;
            if (buildCat == null && !isProducer) return null; // 不在 build 菜单又无转化 → 跳过(内部/特殊件)

            string name = def.PrefabID;
            try { name = Strings.Get("STRINGS.BUILDINGS.PREFABS." + def.PrefabID.ToUpperInvariant() + ".NAME").ToString(); }
            catch { }

            // kanim 动画文件名（用于映射美术图标）
            var animNames = new List<string>();
            try
            {
                if (def.AnimFiles != null)
                    foreach (var af in def.AnimFiles)
                        if (af != null) animNames.Add(af.name);
            }
            catch { }

            // 建造成本：材料类别 + 质量(kg)
            var cost = new List<object>();
            try
            {
                if (def.MaterialCategory != null && def.Mass != null)
                    for (int i = 0; i < def.MaterialCategory.Length && i < def.Mass.Length; i++)
                        cost.Add(new Dictionary<string, object> { { "material", def.MaterialCategory[i] }, { "massKg", def.Mass[i] } });
            }
            catch { }

            return new Dictionary<string, object>
            {
                { "id", def.PrefabID },
                { "name", name },
                { "buildCategory", buildCat }, // build 菜单分类(精炼/氧气/电力…)
                { "animNames", animNames },
                { "powerConsumed_W", def.EnergyConsumptionWhenActive },
                { "powerGenerated_W", def.GeneratorWattageRating },
                { "selfHeat_kW", def.SelfHeatKilowattsWhenActive },
                { "exhaustHeat_kW", def.ExhaustKilowattsWhenActive },
                { "constructionTime_s", def.ConstructionTime },
                { "cost", cost },
                { "converters", converters },
                { "descriptors", DescriptorsOf(go) },
            };
        }

        // 建筑 → build 菜单分类(refining/oxygen/power…)，从 TUNING.BUILDINGS.PLANORDER 建一次性映射
        // 候选分类字符串(含别名 hep/radiation、misc/decor)
        private static readonly string[] CAT_CANDS = {
            "oxygen","power","food","plumbing","hvac","refining","medical","furniture",
            "equipment","utilities","automation","conveyance","rocketry","base","hep","radiation","misc","decor",
        };
        // HashCache.Get().Get() 对部分分类(电力/通风/信号/辐射/装饰)返回 null，
        // 改成把 category 的 HashedString 与已知分类名(多种大小写)直接按哈希比对(不依赖注册)。
        private static string ResolveCat(HashedString cat)
        {
            string s = HashCache.Get().Get(cat);
            if (!string.IsNullOrEmpty(s)) return s.ToLowerInvariant();
            foreach (var c in CAT_CANDS)
            {
                string title = char.ToUpperInvariant(c[0]) + c.Substring(1);
                if (cat == (HashedString)c || cat == (HashedString)title || cat == (HashedString)c.ToUpperInvariant())
                    return c;
            }
            return null;
        }
        private static Dictionary<string, string> _buildCat;
        private static string BuildCategoryOf(string prefabId)
        {
            if (_buildCat == null)
            {
                _buildCat = new Dictionary<string, string>();
                try
                {
                    foreach (var plan in TUNING.BUILDINGS.PLANORDER)
                    {
                        string cat = ResolveCat(plan.category);
                        if (cat != null && plan.buildingAndSubcategoryData != null)
                            foreach (var kv in plan.buildingAndSubcategoryData)
                                if (!_buildCat.ContainsKey(kv.Key)) _buildCat[kv.Key] = cat;
                    }
                }
                catch (Exception e) { Debug.LogWarning("[ONI-Canvas] build category map failed: " + e.Message); }
            }
            return _buildCat.TryGetValue(prefabId, out var c) ? c : null;
        }

        // ---- 小动物 ----
        public static bool TryDumpCritters(string from)
        {
            List<GameObject> prefabs;
            try { prefabs = Assets.GetPrefabsWithComponent<CreatureBrain>(); }
            catch { prefabs = null; }
            if (prefabs == null || prefabs.Count == 0)
            {
                Debug.Log($"[ONI-Canvas] {from}: creature prefabs not ready, will retry.");
                return false;
            }

            var result = new List<Dictionary<string, object>>();
            foreach (var go in prefabs)
            {
                try
                {
                    if (go == null) continue;
                    var smc = go.GetComponent<StateMachineController>();
                    var def = smc != null ? smc.GetDef<CreatureCalorieMonitor.Def>() : null;
                    var diet = def != null ? def.diet : null;
                    if (diet == null || diet.infos == null) continue;

                    var infos = new List<object>();
                    foreach (var info in diet.infos)
                    {
                        var consumed = new List<string>();
                        if (info.consumedTags != null)
                            foreach (var t in info.consumedTags) consumed.Add(t.Name);

                        infos.Add(new Dictionary<string, object>
                        {
                            { "consumes", consumed },
                            { "producedElement", info.producedElement.Name },
                            { "caloriesPerKg", info.caloriesPerKg },
                            { "producedConversionRate", info.producedConversionRate },
                            { "produceSolidTile", info.produceSolidTile },
                        });
                    }
                    if (infos.Count == 0) continue;

                    // 代谢：每秒卡路里损耗（来自 trait 的 Calories.deltaAttribute）。
                    // 游戏算食谱表：消耗kg/周期 = -calorieLossPerSec / caloriesPerKg × 600
                    float calorieLossPerSec = 0f;
                    // 卡路里存量上限(胃容量)=trait 里 Calories.maxAttribute 的修正(STANDARD_STOMACH_SIZE)。
                    // 不喂死亡时间：耗尽时间 = 0.9×maxCalories / |calorieLossPerSec|；驯化再 +10 周期(deathTimer)。
                    float maxCalories = 0f;
                    try
                    {
                        var mods = go.GetComponent<Klei.AI.Modifiers>();
                        if (mods != null && mods.initialTraits != null && mods.initialTraits.Count > 0)
                        {
                            var trait = Db.Get().traits.Get(mods.initialTraits[0]);
                            string caloriesDeltaId = Db.Get().Amounts.Calories.deltaAttribute.Id;
                            string caloriesMaxId = Db.Get().Amounts.Calories.maxAttribute.Id;
                            if (trait != null)
                                foreach (var sm in trait.SelfModifiers)
                                {
                                    if (sm.AttributeId == caloriesDeltaId) calorieLossPerSec = sm.Value;
                                    else if (sm.AttributeId == caloriesMaxId) maxCalories = sm.Value;
                                }
                        }
                    }
                    catch { }

                    // 输出产物机制（每消耗 1 千卡产出多少 kg 某元素）
                    object output = null;
                    try
                    {
                        var prod = go.GetComponent<CaloriesConsumedElementProducer>();
                        if (prod != null)
                            output = new Dictionary<string, object>
                            {
                                { "element", prod.producedElement.ToString() },
                                { "kgPerKcal", prod.kgProducedPerKcalConsumed },
                            };
                    }
                    catch { }

                    var entry = new Dictionary<string, object>
                    {
                        { "id", go.name },
                        { "name", go.name },
                        { "nameZh", NameOf(go) },
                        { "animName", AnimNameOf(go) },
                        { "maxPoopKG", def.maxPoopSizeKG },
                        { "minCaloriesBeforePooping", def.minConsumedCaloriesBeforePooping },
                        { "calorieLossPerSec", calorieLossPerSec },
                        { "maxCalories", maxCalories },
                        { "output", output },
                        { "diet", infos },
                    };
                    SoftStats(go, entry);
                    result.Add(entry);
                }
                catch (Exception e)
                {
                    Debug.LogWarning($"[ONI-Canvas] critter skipped ({go?.name}): {e.Message}");
                }
            }

            File.WriteAllText(Path.Combine(OutDir(), "critters.json"),
                JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} critters (from {from}) → {OutDir()}/critters.json");
            return true;
        }

        // ---- 特殊小动物/巢穴 ----
        public static bool TryDumpSpecialCritters(string from)
        {
            var result = new Dictionary<string, object>
            {
                { "prefabs", new List<object>() },
                { "tuning", new Dictionary<string, object>() },
                { "defs", new Dictionary<string, object>() },
            };

            var prefabList = (List<object>)result["prefabs"];
            foreach (var id in new[] { "Bee", "BeeBaby", "BeeHive" })
            {
                var go = PrefabById(id);
                prefabList.Add(DumpSpecialPrefab(id, go));
            }

            bool anyPrefab = false;
            foreach (var item in prefabList)
            {
                var row = item as Dictionary<string, object>;
                if (row != null && row.TryGetValue("exists", out var exists) && exists is bool b && b)
                    anyPrefab = true;
            }
            if (!anyPrefab)
            {
                Debug.Log($"[ONI-Canvas] {from}: special critter prefabs not ready, will retry.");
                return false;
            }

            var tuning = (Dictionary<string, object>)result["tuning"];
            tuning["BeeTuning"] = DumpStaticFields("BeeTuning");
            tuning["BeeHiveTuning"] = DumpStaticFields("BeeHiveTuning");

            var defs = (Dictionary<string, object>)result["defs"];
            foreach (var typeName in new[] {
                "BeeForagingMonitor+Def",
                "BeehiveCalorieMonitor+Def",
                "BeeForageStates+Def",
                "HiveEating+Def",
                "HiveGrowth+Def",
                "HiveHarvest+Def",
            })
                defs[typeName] = DumpDefaultInstance(typeName);

            File.WriteAllText(Path.Combine(OutDir(), "special-critters.json"),
                JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped special critters (from {from}) → {OutDir()}/special-critters.json");
            return true;
        }

        private static GameObject PrefabById(string id)
        {
            try
            {
                var prefab = Assets.GetPrefab((Tag)id);
                if (prefab != null) return prefab.gameObject;
            }
            catch { }
            try
            {
                foreach (var prefab in Assets.Prefabs)
                    if (prefab != null && prefab.name == id) return prefab.gameObject;
            }
            catch { }
            return null;
        }

        private static Dictionary<string, object> DumpSpecialPrefab(string id, GameObject go)
        {
            var entry = new Dictionary<string, object>
            {
                { "id", id },
                { "exists", go != null },
            };
            if (go == null) return entry;

            entry["name"] = go.name;
            entry["nameZh"] = NameOf(go);
            entry["animName"] = AnimNameOf(go);

            var components = new List<object>();
            foreach (var c in go.GetComponents<Component>())
            {
                if (c == null) continue;
                components.Add(new Dictionary<string, object>
                {
                    { "type", c.GetType().FullName },
                    { "fields", DumpInstanceFields(c, 32) },
                });
            }
            entry["components"] = components;
            SoftStats(go, entry);
            return entry;
        }

        private static Dictionary<string, object> DumpStaticFields(string typeName)
        {
            var type = typeof(Assets).Assembly.GetType(typeName);
            var result = new Dictionary<string, object>
            {
                { "type", typeName },
                { "exists", type != null },
            };
            if (type == null) return result;

            foreach (var f in type.GetFields(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static))
            {
                if (f.Name.Contains("Callback")) continue;
                try
                {
                    var simple = SimpleValue(f.GetValue(null), 0);
                    if (simple != null) result[f.Name] = simple;
                }
                catch { }
            }
            return result;
        }

        private static Dictionary<string, object> DumpDefaultInstance(string typeName)
        {
            var type = typeof(Assets).Assembly.GetType(typeName);
            var result = new Dictionary<string, object>
            {
                { "type", typeName },
                { "exists", type != null },
            };
            if (type == null) return result;

            try
            {
                var obj = Activator.CreateInstance(type, true);
                result["fields"] = DumpInstanceFields(obj, 64);
            }
            catch (Exception e)
            {
                result["error"] = e.GetType().Name + ": " + e.Message;
            }
            return result;
        }

        private static Dictionary<string, object> DumpInstanceFields(object obj, int maxFields)
        {
            var result = new Dictionary<string, object>();
            if (obj == null) return result;
            int n = 0;
            foreach (var f in obj.GetType().GetFields(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance))
            {
                if (n >= maxFields) break;
                if (f.Name.Contains("Callback")) continue;
                try
                {
                    var simple = SimpleValue(f.GetValue(obj), 0);
                    if (simple != null)
                    {
                        result[f.Name] = simple;
                        n++;
                    }
                }
                catch { }
            }
            return result;
        }

        private static object SimpleValue(object value, int depth)
        {
            if (value == null) return null;
            if (value is string || value is bool || value is byte || value is sbyte ||
                value is short || value is ushort || value is int || value is uint ||
                value is long || value is ulong || value is float || value is double ||
                value is decimal)
                return value;

            var type = value.GetType();
            if (type.IsEnum) return value.ToString();
            if (type.FullName == "Tag")
            {
                try { return Traverse.Create(value).Property("Name").GetValue<string>(); }
                catch { return value.ToString(); }
            }
            if (type.FullName == "HashedString")
            {
                try { return HashCache.Get().Get((HashedString)value); }
                catch { return value.ToString(); }
            }
            if (type.FullName == "SimHashes") return value.ToString();
            if (value is Vector2 v2) return new Dictionary<string, object> { { "x", v2.x }, { "y", v2.y } };
            if (value is Vector3 v3) return new Dictionary<string, object> { { "x", v3.x }, { "y", v3.y }, { "z", v3.z } };

            if (depth < 1 && value is System.Collections.IEnumerable en)
            {
                var list = new List<object>();
                int n = 0;
                foreach (var item in en)
                {
                    if (n++ >= 24) break;
                    var simple = SimpleValue(item, depth + 1);
                    if (simple != null) list.Add(simple);
                }
                return list;
            }
            return value.ToString();
        }

        // ---- 元素（物质）图标信息 ----
        public static bool TryDumpElements(string from)
        {
            var elements = ElementLoader.elements;
            if (elements == null || elements.Count == 0)
            {
                Debug.Log($"[ONI-Canvas] {from}: elements not ready, will retry.");
                return false;
            }

            var result = new List<Dictionary<string, object>>();
            foreach (var el in elements)
            {
                try
                {
                    var sub = el.substance;
                    string animName = null;
                    try { animName = sub != null && sub.anim != null ? sub.anim.name : null; }
                    catch { }
                    string uiColour = null;
                    try
                    {
                        var c = sub.uiColour;
                        uiColour = $"{c.r:X2}{c.g:X2}{c.b:X2}";
                    }
                    catch { }

                    result.Add(new Dictionary<string, object>
                    {
                        { "id", el.id.ToString() },
                        { "animName", animName },
                        { "uiColour", uiColour },
                    });
                }
                catch { }
            }

            File.WriteAllText(Path.Combine(OutDir(), "elements.json"),
                JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} elements (from {from}) → {OutDir()}/elements.json");
            return true;
        }

        // ---- ComplexRecipe（玩家选配方：制冰机/碎石机/精炼/食物机…）游戏 codex 生产源/应用全靠它 ----
        public static bool TryDumpComplexRecipes(string from)
        {
            var mgr = ComplexRecipeManager.Get();
            if (mgr == null || mgr.recipes == null || mgr.recipes.Count == 0)
            {
                Debug.Log($"[ONI-Canvas] {from}: complex recipes not ready, will retry.");
                return false;
            }

            var result = new List<Dictionary<string, object>>();
            foreach (var r in mgr.recipes)
            {
                try
                {
                    var ins = new List<object>();
                    if (r.ingredients != null)
                        foreach (var i in r.ingredients)
                            ins.Add(new Dictionary<string, object> { { "material", i.material.Name }, { "amount", i.amount } });

                    var outs = new List<object>();
                    if (r.results != null)
                        foreach (var o in r.results)
                            outs.Add(new Dictionary<string, object> { { "material", o.material.Name }, { "amount", o.amount } });

                    var fabs = new List<string>();
                    if (r.fabricators != null)
                        foreach (var f in r.fabricators) fabs.Add(f.Name);

                    result.Add(new Dictionary<string, object>
                    {
                        { "id", r.id },
                        { "fabricators", fabs },
                        { "time_s", r.time },
                        { "ingredients", ins },
                        { "results", outs },
                    });
                }
                catch (Exception e) { Debug.LogWarning($"[ONI-Canvas] complex recipe skipped ({r?.id}): {e.Message}"); }
            }

            File.WriteAllText(Path.Combine(OutDir(), "complex-recipes.json"),
                JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} complex recipes (from {from}) → {OutDir()}/complex-recipes.json");
            return true;
        }

        // ---- 食物：卡路里/品质/腐烂/效果（EdiblesManager.FoodInfo）----
        // 不能用 GetAllFoodTypes()——它在主菜单会 Debug.Assert(SaveLoader.Instance!=null) 触发断言错误，
        // 被 ONI 异常追踪标记并禁用 mod。直接读私有静态 s_allFoodTypes 字段绕过断言。
        public static bool TryDumpFoods(string from)
        {
            List<EdiblesManager.FoodInfo> foods = null;
            try
            {
                var fld = typeof(EdiblesManager).GetField("s_allFoodTypes", BindingFlags.NonPublic | BindingFlags.Static);
                foods = fld?.GetValue(null) as List<EdiblesManager.FoodInfo>;
            }
            catch { foods = null; }
            if (foods == null || foods.Count == 0) { Debug.Log($"[ONI-Canvas] {from}: foods not ready"); return false; }

            var result = new List<Dictionary<string, object>>();
            foreach (var f in foods)
            {
                try
                {
                    result.Add(new Dictionary<string, object>
                    {
                        { "id", f.Id },
                        { "calories", f.CaloriesPerUnit },
                        { "quality", f.Quality },
                        { "spoilTime_s", f.SpoilTime },
                        { "effects", f.Effects ?? new List<string>() },
                    });
                }
                catch { }
            }
            File.WriteAllText(Path.Combine(OutDir(), "foods.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} foods (from {from})");
            return true;
        }

        // ---- 间歇泉：产出元素/温度/喷发速率/喷发占比/年活跃占比（GeyserConfigurator.GeyserType 静态表）----
        public static bool TryDumpGeysers(string from)
        {
            var fld = typeof(GeyserConfigurator).GetField("geyserTypes", BindingFlags.NonPublic | BindingFlags.Static);
            var list = fld?.GetValue(null) as System.Collections.IEnumerable;
            if (list == null) { Debug.Log($"[ONI-Canvas] {from}: geyserTypes not ready"); return false; }

            // 名称：从间歇泉 prefab 拿中文名（按 typeId 关联）
            var nameByType = new Dictionary<string, string>();
            try
            {
                foreach (var go in Assets.GetPrefabsWithTag(GameTags.GeyserFeature))
                {
                    var geyser = go.GetComponent<Geyser>();
                    if (geyser == null) continue;
                    var typeId = Traverse.Create(geyser.configuration).Field("typeId").GetValue();
                    if (typeId != null) nameByType[typeId.ToString()] = go.GetProperName();
                }
            }
            catch { }

            var result = new List<Dictionary<string, object>>();
            foreach (var gt in list)
            {
                try
                {
                    var tr = Traverse.Create(gt);
                    string id = tr.Field("id").GetValue()?.ToString();
                    if (string.IsNullOrEmpty(id) || id == "Blank") continue;
                    var elem = tr.Field("element").GetValue();
                    result.Add(new Dictionary<string, object>
                    {
                        { "id", id },
                        { "name", nameByType.TryGetValue(id, out var nm) ? nm : null },
                        { "element", elem?.ToString() },
                        { "temperature", tr.Field("temperature").GetValue<float>() },
                        { "minRatePerCycle", tr.Field("minRatePerCycle").GetValue<float>() },
                        { "maxRatePerCycle", tr.Field("maxRatePerCycle").GetValue<float>() },
                        { "minIterationLength", tr.Field("minIterationLength").GetValue<float>() },
                        { "maxIterationLength", tr.Field("maxIterationLength").GetValue<float>() },
                        { "minIterationPercent", tr.Field("minIterationPercent").GetValue<float>() },
                        { "maxIterationPercent", tr.Field("maxIterationPercent").GetValue<float>() },
                        { "minYearLength", tr.Field("minYearLength").GetValue<float>() },
                        { "maxYearLength", tr.Field("maxYearLength").GetValue<float>() },
                        { "minYearPercent", tr.Field("minYearPercent").GetValue<float>() },
                        { "maxYearPercent", tr.Field("maxYearPercent").GetValue<float>() },
                    });
                }
                catch { }
            }
            File.WriteAllText(Path.Combine(OutDir(), "geysers.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} geysers (from {from})");
            return true;
        }

        // ---- 装备：槽位/质量/属性加成（Equippable.def = EquipmentDef）----
        public static bool TryDumpEquipment(string from)
        {
            List<GameObject> prefabs;
            try { prefabs = Assets.GetPrefabsWithComponent<Equippable>(); } catch { prefabs = null; }
            if (prefabs == null || prefabs.Count == 0) { Debug.Log($"[ONI-Canvas] {from}: equippables not ready"); return false; }

            var result = new List<Dictionary<string, object>>();
            foreach (var go in prefabs)
            {
                try
                {
                    var eq = go.GetComponent<Equippable>();
                    var def = eq != null ? eq.def : null;
                    if (def == null) continue;
                    var mods = new List<object>();
                    if (def.AttributeModifiers != null)
                        foreach (var m in def.AttributeModifiers)
                            mods.Add(new Dictionary<string, object> { { "attr", m.AttributeId }, { "value", m.Value }, { "text", SafeFmt(m) } });
                    result.Add(new Dictionary<string, object>
                    {
                        { "id", go.PrefabID().Name },
                        { "name", go.GetProperName() },
                        { "slot", def.Slot },
                        { "mass", def.Mass },
                        { "modifiers", mods },
                    });
                }
                catch { }
            }
            File.WriteAllText(Path.Combine(OutDir(), "equipment.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} equipment (from {from})");
            return true;
        }

        private static string SafeFmt(Klei.AI.AttributeModifier m)
        {
            try { return m.GetFormattedString(); } catch { return null; }
        }

        // ---- 疾病：强度/适宜温度范围（Db.Diseases）----
        public static bool TryDumpDiseases(string from)
        {
            var db = Db.Get();
            var diseases = db?.Diseases?.resources;
            if (diseases == null || diseases.Count == 0) { Debug.Log($"[ONI-Canvas] {from}: diseases not ready"); return false; }

            var result = new List<Dictionary<string, object>>();
            foreach (var d in diseases)
            {
                try
                {
                    var tr = Traverse.Create(d);
                    var tRange = tr.Field("temperatureRange").GetValue();
                    var trr = Traverse.Create(tRange);
                    result.Add(new Dictionary<string, object>
                    {
                        { "id", d.Id },
                        { "name", d.Name },
                        { "desc", SafeDesc(d) },
                        { "strength", tr.Field("strength").GetValue<float>() },
                        { "minViableTemp", trr.Field("minViable").GetValue<float>() },
                        { "maxViableTemp", trr.Field("maxViable").GetValue<float>() },
                    });
                }
                catch { }
            }
            File.WriteAllText(Path.Combine(OutDir(), "diseases.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} diseases (from {from})");
            return true;
        }

        private static string SafeDesc(object disease)
        {
            try { return Traverse.Create(disease).Property("Description").GetValue()?.ToString(); }
            catch { return null; }
        }

        // ---- 全 prefab 显示名：权威 id→中文名（GetProperName），一举消除所有英文 ----
        public static bool TryDumpPrefabNames(string from)
        {
            var prefabs = Assets.Prefabs;
            if (prefabs == null || prefabs.Count == 0) { Debug.Log($"[ONI-Canvas] {from}: prefabs not ready (names)"); return false; }
            var result = new Dictionary<string, string>();
            foreach (var kpid in prefabs)
            {
                try
                {
                    if (kpid == null) continue;
                    string id = kpid.PrefabID().Name;
                    if (string.IsNullOrEmpty(id) || result.ContainsKey(id)) continue;
                    string nm = kpid.gameObject != null ? kpid.gameObject.GetProperName() : null;
                    if (!string.IsNullOrEmpty(nm)) result[id] = nm;
                }
                catch { }
            }
            File.WriteAllText(Path.Combine(OutDir(), "prefab-names.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} prefab names (from {from})");
            return true;
        }

        // ---- 建造材料：每个建筑材料类别 → 可用元素（MaterialSelector.GetValidMaterials）----
        public static bool TryDumpMaterialClasses(string from)
        {
            var defs = Assets.BuildingDefs;
            if (defs == null || defs.Count == 0) { Debug.Log($"[ONI-Canvas] {from}: building defs not ready (matclass)"); return false; }

            var cats = new HashSet<string>();
            foreach (var def in defs)
            {
                if (def?.MaterialCategory == null) continue;
                foreach (var mc in def.MaterialCategory)
                    foreach (var t in (mc ?? "").Split('&'))
                        if (!string.IsNullOrEmpty(t)) cats.Add(t);
            }

            var result = new List<Dictionary<string, object>>();
            foreach (var cat in cats)
            {
                try
                {
                    var tag = new Tag(cat);
                    if (ElementLoader.GetElement(tag) != null) continue; // 本身是元素的(铅/钢)不算材料类别
                    var valid = MaterialSelector.GetValidMaterials(tag, true);
                    var mats = new List<string>();
                    if (valid != null) foreach (var t in valid) mats.Add(t.Name);
                    if (mats.Count == 0) continue;
                    result.Add(new Dictionary<string, object> { { "id", cat }, { "validMaterials", mats } });
                }
                catch { }
            }
            File.WriteAllText(Path.Combine(OutDir(), "material-classes.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} material classes (from {from})");
            return true;
        }

        // ---- 房间：类型/类别/效果（Db.RoomTypes）----
        public static bool TryDumpRooms(string from)
        {
            var roomTypes = Db.Get()?.RoomTypes;
            var list = roomTypes != null ? Traverse.Create(roomTypes).Field("resources").GetValue() as System.Collections.IEnumerable : null;
            if (list == null) { Debug.Log($"[ONI-Canvas] {from}: room types not ready"); return false; }

            var result = new List<Dictionary<string, object>>();
            foreach (var rt in list)
            {
                try
                {
                    var tr = Traverse.Create(rt);
                    var cat = tr.Property("category").GetValue();
                    string catName = cat != null ? Traverse.Create(cat).Property("Name").GetValue()?.ToString() : null;
                    result.Add(new Dictionary<string, object>
                    {
                        { "id", tr.Property("Id").GetValue()?.ToString() },
                        { "name", tr.Property("Name").GetValue()?.ToString() },
                        { "category", catName },
                        { "effect", tr.Property("effect").GetValue()?.ToString() },
                        { "effects", tr.Property("effects").GetValue() as string[] ?? new string[0] },
                    });
                }
                catch { }
            }
            if (result.Count == 0) return false;
            File.WriteAllText(Path.Combine(OutDir(), "rooms.json"), JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} rooms (from {from})");
            return true;
        }

        // ---- 复制人：基础属性（Db.Attributes）----
        public static bool TryDumpDuplicant(string from)
        {
            var attrs = Db.Get()?.Attributes;
            var list = attrs != null ? Traverse.Create(attrs).Field("resources").GetValue() as System.Collections.IEnumerable : null;
            if (list == null) { Debug.Log($"[ONI-Canvas] {from}: attributes not ready"); return false; }

            var result = new List<Dictionary<string, object>>();
            foreach (var a in list)
            {
                try
                {
                    var tr = Traverse.Create(a);
                    result.Add(new Dictionary<string, object>
                    {
                        { "id", tr.Property("Id").GetValue()?.ToString() },
                        { "name", tr.Field("Name").GetValue()?.ToString() },
                        { "baseValue", tr.Field("BaseValue").GetValue<float>() },
                        { "desc", tr.Field("Description").GetValue()?.ToString() },
                    });
                }
                catch { }
            }
            if (result.Count == 0) return false;
            File.WriteAllText(Path.Combine(OutDir(), "duplicant-attributes.json"), JsonConvert.SerializeObject(result, Formatting.Indented));

            // 复制人生物学(codex 实际展示的，比基础属性有用得多)：耗氧/产CO2/卡路里/膀胱
            try
            {
                var bs = TUNING.DUPLICANTSTATS.STANDARD.BaseStats;
                var bio = new Dictionary<string, object>
                {
                    { "oxygenPerSec_g", bs.OXYGEN_USED_PER_SECOND * 1000f },
                    { "co2ConversionRate", bs.OXYGEN_TO_CO2_CONVERSION },
                    { "co2PerSec_g", bs.OXYGEN_USED_PER_SECOND * bs.OXYGEN_TO_CO2_CONVERSION * 1000f },
                    { "caloriesPerCycle", bs.CALORIES_BURNED_PER_CYCLE },
                    { "bladderIncreasePerSec", bs.BLADDER_INCREASE_PER_SECOND },
                };
                File.WriteAllText(Path.Combine(OutDir(), "duplicant-biology.json"), JsonConvert.SerializeObject(bio, Formatting.Indented));
                Debug.Log("[ONI-Canvas] dumped duplicant biology");
            }
            catch (Exception e) { Debug.LogWarning("[ONI-Canvas] duplicant biology failed: " + e.Message); }

            Debug.Log($"[ONI-Canvas] dumped {result.Count} duplicant attributes (from {from})");
            return true;
        }

        // ---- 物品图标：用游戏自身 Def.GetUISprite（= 物品 kanim 的 "ui" symbol）导出 PNG ----
        // 元素/液体/气体跳过（我们已用 wiki 的漂亮水滴图；游戏的是通用 element_liquid 染色，不要）
        public static bool TryDumpIcons(string from)
        {
            var prefabs = Assets.Prefabs;
            if (prefabs == null || prefabs.Count == 0)
            {
                Debug.Log($"[ONI-Canvas] {from}: prefabs not ready, will retry.");
                return false;
            }
            string dir = Path.Combine(OutDir(), "icons");
            Directory.CreateDirectory(dir);

            int n = 0, skip = 0;
            foreach (var kpid in prefabs)
            {
                try
                {
                    if (kpid == null) continue;
                    var go = kpid.gameObject;
                    if (go == null) continue;
                    string id = kpid.PrefabID().Name;
                    if (string.IsNullOrEmpty(id)) continue;
                    // 元素自带于 ElementLoader 的跳过（保留 wiki 图标）
                    if (ElementLoader.GetElement(kpid.PrefabID()) != null) { skip++; continue; }
                    string path = Path.Combine(dir, id + ".png");
                    if (File.Exists(path)) { skip++; continue; }
                    var t = Def.GetUISprite(go);
                    if (t == null || t.first == null) continue;
                    if (SaveSprite(t.first, t.second, path)) n++;
                }
                catch { }
            }
            Debug.Log($"[ONI-Canvas] dumped {n} item icons (skip {skip}, from {from}) → {dir}");
            return true;
        }

        // 把 Sprite（可能在不可读的 kanim 图集里）经 RenderTexture blit 读出，按 tint 乘色，编码 PNG
        private static bool SaveSprite(Sprite sprite, Color tint, string path)
        {
            try
            {
                var tex = sprite.texture;
                if (tex == null) return false;
                var r = sprite.textureRect;
                int w = Mathf.RoundToInt(r.width), h = Mathf.RoundToInt(r.height);
                if (w <= 0 || h <= 0) return false;

                var rt = RenderTexture.GetTemporary(tex.width, tex.height, 0, RenderTextureFormat.ARGB32);
                Graphics.Blit(tex, rt);
                var prev = RenderTexture.active;
                RenderTexture.active = rt;
                var readable = new Texture2D(w, h, TextureFormat.ARGB32, false);
                readable.ReadPixels(new Rect(r.x, r.y, w, h), 0, 0);
                readable.Apply();
                RenderTexture.active = prev;
                RenderTexture.ReleaseTemporary(rt);

                if (tint != Color.white)
                {
                    var px = readable.GetPixels();
                    for (int i = 0; i < px.Length; i++)
                    {
                        px[i].r *= tint.r; px[i].g *= tint.g; px[i].b *= tint.b;
                    }
                    readable.SetPixels(px);
                    readable.Apply();
                }

                File.WriteAllBytes(path, ImageConversion.EncodeToPNG(readable));
                UnityEngine.Object.Destroy(readable);
                return true;
            }
            catch { return false; }
        }

        // 游戏显示的全部属性行（= 数据库页面所示：卡路里/寿命/温度/装饰/生长/效果…）
        private static List<object> DescriptorsOf(GameObject go)
        {
            var list = new List<object>();
            try
            {
                var ds = GameUtil.GetAllDescriptors(go, true);
                if (ds != null)
                    foreach (var d in ds)
                    {
                        string text = null, tip = null;
                        try { text = Traverse.Create(d).Field("text").GetValue<string>(); } catch { }
                        try { tip = Traverse.Create(d).Field("tooltipText").GetValue<string>(); } catch { }
                        text = StripTags(text);
                        if (!string.IsNullOrEmpty(text))
                            list.Add(new Dictionary<string, object> { { "text", text }, { "tip", StripTags(tip) } });
                    }
            }
            catch { }
            return list;
        }

        private static string StripTags(string s)
        {
            if (string.IsNullOrEmpty(s)) return s;
            return System.Text.RegularExpressions.Regex.Replace(s, "<[^>]*>", "");
        }

        // 实体软属性：装饰/温度/蛋/孵化/光照（从各组件直接取，prefab 上就有）
        private static void SoftStats(GameObject go, Dictionary<string, object> dst)
        {
            var smc = go.GetComponent<StateMachineController>();
            try { var dp = go.GetComponent<DecorProvider>(); if (dp != null) { dst["decor"] = dp.baseDecor; dst["decorRange"] = dp.baseRadius; } }
            catch { }
            // 温度：理想/致死范围 — codex 用 CritterTemperatureMonitor.Def(TemperatureVulnerable 在 prefab 上是 NaN)
            try
            {
                var td = smc != null ? smc.GetDef<CritterTemperatureMonitor.Def>() : null;
                if (td != null)
                {
                    dst["tempComfortLowK"] = td.temperatureColdUncomfortable;
                    dst["tempComfortHighK"] = td.temperatureHotUncomfortable;
                    dst["tempLethalLowK"] = td.temperatureColdDeadly;
                    dst["tempLethalHighK"] = td.temperatureHotDeadly;
                }
            }
            catch { }
            // 寿命：Age maxAttribute(codex 用 Modifiers.GetPreModifiers)
            try
            {
                var mods = go.GetComponent<Klei.AI.Modifiers>();
                if (mods != null)
                {
                    var maxAge = Db.Get().Amounts.Age.maxAttribute;
                    float v = Klei.AI.AttributeInstance.GetTotalValue(maxAge, mods.GetPreModifiers(maxAge));
                    if (v > 0f) dst["maxAgeCycles"] = v;
                }
            }
            catch { }
            // 所需空间
            try { var od = smc != null ? smc.GetDef<OvercrowdingMonitor.Def>() : null; if (od != null && od.spaceRequiredPerCreature > 0) dst["spaceRequired"] = od.spaceRequiredPerCreature; }
            catch { }
            // 掉落物(屠宰)
            try
            {
                var bu = go.GetComponent<Butcherable>();
                if (bu != null && bu.drops != null && bu.drops.Count > 0)
                {
                    var drops = new List<object>();
                    foreach (var kv in bu.drops) drops.Add(new Dictionary<string, object> { { "id", kv.Key }, { "amount", kv.Value } });
                    dst["drops"] = drops;
                }
            }
            catch { }
            try { var iv = go.GetComponent<IlluminationVulnerable>(); if (iv != null) dst["prefersDarkness"] = Traverse.Create(iv).Field("prefersDarkness").GetValue<bool>(); }
            catch { }
            try
            {
                if (smc != null)
                {
                    var fd = smc.GetDef<FertilityMonitor.Def>();
                    if (fd != null)
                    {
                        dst["eggId"] = fd.eggPrefab.Name;
                        dst["fertileCycles"] = fd.baseFertileCycles;
                        // 蛋 prefab：蛋质量(kg)/蛋壳比(→石灰=质量×比)/孵化周期/幼体生长期。
                        // 注意 IncubationMonitor.Def 挂在蛋上、不在成体上（成体 GetDef 取不到）。
                        try
                        {
                            var eggGo = Assets.GetPrefab(fd.eggPrefab);
                            if (eggGo != null)
                            {
                                var pe = eggGo.GetComponent<PrimaryElement>();
                                if (pe != null && pe.Mass > 0f) dst["eggMassKg"] = pe.Mass;
                                var eggSmc = eggGo.GetComponent<StateMachineController>();
                                var incDef = eggSmc != null ? eggSmc.GetDef<IncubationMonitor.Def>() : null;
                                if (incDef != null)
                                {
                                    dst["eggShellRatio"] = incDef.eggShellRatio;
                                    if (incDef.baseIncubationRate > 0f) dst["incubationCycles"] = 100f / (incDef.baseIncubationRate * 600f);
                                    // 幼体 → 成年阈值 adultThreshold(周期) = 幼体生长期 G；成年期 A = 寿命 − G。
                                    try
                                    {
                                        var babyGo = Assets.GetPrefab(incDef.spawnedCreature);
                                        var babySmc = babyGo != null ? babyGo.GetComponent<StateMachineController>() : null;
                                        var bm = babySmc != null ? babySmc.GetDef<BabyMonitor.Def>() : null;
                                        if (bm != null) dst["babyGrowthCycles"] = bm.adultThreshold;
                                    }
                                    catch { }
                                }
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        // 实体本地化名（运行时为中文）
        private static string NameOf(GameObject go)
        {
            try { var ks = go.GetComponent<KSelectable>(); if (ks != null) return ks.GetName(); }
            catch { }
            return go.name;
        }

        // 实体的 kanim 动画文件名（用于图标映射）
        private static string AnimNameOf(GameObject go)
        {
            try
            {
                var kbac = go.GetComponent<KBatchedAnimController>();
                if (kbac == null) return null;
                var files = Traverse.Create(kbac).Field("animFiles").GetValue<KAnimFile[]>();
                if (files != null && files.Length > 0 && files[0] != null) return files[0].name;
            }
            catch { }
            return null;
        }

        // 读 ConsumeInfo[]（{tag, massConsumptionRate}）→ Port 列表（反射兼容多种 ConsumeInfo 类型）
        private static List<object> ReadConsumes(object arr)
        {
            var list = new List<object>();
            if (arr is System.Collections.IEnumerable en)
            {
                foreach (var ci in en)
                {
                    try
                    {
                        var t = ci.GetType();
                        var tagObj = t.GetField("tag")?.GetValue(ci);
                        var rateObj = t.GetField("massConsumptionRate")?.GetValue(ci);
                        string name = tagObj != null ? Traverse.Create(tagObj).Property("Name").GetValue<string>() : null;
                        float rate = rateObj is float f ? f : 0f;
                        if (!string.IsNullOrEmpty(name)) list.Add(Port(name, rate * 1000f));
                    }
                    catch { }
                }
            }
            return list;
        }

        // ---- 植物 ----
        public static bool TryDumpPlants(string from)
        {
            List<GameObject> prefabs;
            try { prefabs = Assets.GetPrefabsWithComponent<Growing>(); }
            catch { prefabs = null; }
            if (prefabs == null || prefabs.Count == 0)
            {
                Debug.Log($"[ONI-Canvas] {from}: plant prefabs not ready, will retry.");
                return false;
            }

            var result = new List<Dictionary<string, object>>();
            foreach (var go in prefabs)
            {
                try
                {
                    if (go == null) continue;

                    // 消耗：浇水(IrrigationMonitor) + 施肥(FertilizationMonitor) + 吸气(ElementConsumer/PassiveElementConsumer)
                    var smc = go.GetComponent<StateMachineController>();
                    var irrigation = new List<object>();
                    var fertilization = new List<object>();
                    try
                    {
                        var d = smc != null ? smc.GetDef<IrrigationMonitor.Def>() : null;
                        if (d != null) irrigation = ReadConsumes(Traverse.Create(d).Field("consumedElements").GetValue());
                    }
                    catch { }
                    try
                    {
                        var d = smc != null ? smc.GetDef<FertilizationMonitor.Def>() : null;
                        if (d != null) fertilization = ReadConsumes(Traverse.Create(d).Field("consumedElements").GetValue());
                    }
                    catch { }
                    object gasConsumption = null;
                    try
                    {
                        var ec = go.GetComponent<ElementConsumer>();
                        if (ec != null) gasConsumption = Port(ec.elementToConsume.ToString(), ec.consumptionRate * 1000f);
                        else
                        {
                            var pec = go.GetComponent<PassiveElementConsumer>();
                            if (pec != null) gasConsumption = Port(pec.elementToConsume.ToString(), pec.consumptionRate * 1000f);
                        }
                    }
                    catch { }

                    // 产出（作物/种子）
                    var crop = go.GetComponent<Crop>();
                    var produces = crop != null ? CropProduction(crop.cropVal) : null;

                    // 成长自：种子(SeedProducer.seedInfo.seedId)
                    string seedId = null;
                    try { var sp = go.GetComponent<SeedProducer>(); if (sp != null) seedId = Traverse.Create(sp).Field("seedInfo").Field("seedId").GetValue()?.ToString(); }
                    catch { }

                    var pentry = new Dictionary<string, object>
                    {
                        { "id", go.name },
                        { "nameZh", NameOf(go) },
                        { "animName", AnimNameOf(go) },
                        { "seedId", seedId },
                        { "irrigation", irrigation },
                        { "fertilization", fertilization },
                        { "gasConsumption", gasConsumption },
                        { "produces", produces },
                    };
                    SoftStats(go, pentry);
                    result.Add(pentry);
                }
                catch (Exception e)
                {
                    Debug.LogWarning($"[ONI-Canvas] plant skipped ({go?.name}): {e.Message}");
                }
            }

            File.WriteAllText(Path.Combine(OutDir(), "plants.json"),
                JsonConvert.SerializeObject(result, Formatting.Indented));
            Debug.Log($"[ONI-Canvas] dumped {result.Count} plants (from {from}) → {OutDir()}/plants.json");
            return true;
        }

        private static Dictionary<string, object> CropProduction(Crop.CropVal crop)
        {
            if (crop == null) return null;

            // U60 stores ordered product rows, with a float quantity even when
            // the original one-product constructor accepted an integer.
            var products = new List<Dictionary<string, object>>();
            if (crop.products != null)
            {
                foreach (var product in crop.products)
                {
                    products.Add(new Dictionary<string, object>
                    {
                        { "cropId", product.cropId },
                        { "numProduced", product.quantity },
                    });
                }
            }

            // Keep existing single-output consumers compatible, without
            // manufacturing a product when the authoritative list is empty.
            var first = products.Count > 0 ? products[0] : null;
            return new Dictionary<string, object>
            {
                { "cropId", first?["cropId"] },
                { "numProduced", first?["numProduced"] },
                { "cropDuration_s", crop.cropDuration },
                { "renewable", crop.renewable },
                { "products", products },
            };
        }

        private static Dictionary<string, object> Port(string element, float rate, bool store = false)
        {
            return new Dictionary<string, object>
            {
                { "element", element },
                { "rate_g_s", rate },
                { "store", store },
            };
        }
    }
}
