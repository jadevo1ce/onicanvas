using System;
using System.IO;
using System.Linq;
using System.Reflection;

class P
{
    static Assembly a;

    static void F(string tn)
    {
        var t = a.GetType(tn);
        Console.WriteLine("== " + tn + (t == null ? " ✗" : t.IsValueType ? " (struct)" : "") + " ==");
        if (t == null) return;
        foreach (var f in t
            .GetFields(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static)
            .Where(f => !f.Name.Contains("Callback"))
            .Take(16))
        {
            Console.WriteLine($"  {(f.IsStatic ? "S " : "")}{f.FieldType.Name} {f.Name}");
        }
    }

    static void Main(string[] args)
    {
        var defaultManaged = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.Personal),
            "Library",
            "Application Support",
            "Steam",
            "steamapps",
            "common",
            "OxygenNotIncluded",
            "OxygenNotIncluded.app",
            "Contents",
            "Resources",
            "Data",
            "Managed"
        );
        var managed = args.FirstOrDefault()
            ?? Environment.GetEnvironmentVariable("ONI_GAME_MANAGED")
            ?? defaultManaged;
        if (!Directory.Exists(managed))
        {
            throw new DirectoryNotFoundException(
                $"找不到 ONI Managed 目录：{managed}。请传入目录参数或设置 ONI_GAME_MANAGED。"
            );
        }

        var resolver = new PathAssemblyResolver(Directory.GetFiles(managed, "*.dll"));
        using var context = new MetadataLoadContext(resolver, "mscorlib");
        a = context.LoadFromAssemblyPath(Path.Combine(managed, "Assembly-CSharp.dll"));
        F("TemperatureVulnerable");
        F("IncubationMonitor+Def");
        F("IlluminationVulnerable+Def");
        F("IlluminationVulnerable");
        var amounts = a.GetType("Klei.AI.Amounts");
        Console.WriteLine(
            "Amounts.Age: " +
            (amounts?.GetField("Age", BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static) != null ? "✓" : "✗")
        );
        F("WiltCondition+Def");
    }
}
