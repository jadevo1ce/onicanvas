// 跑：npx tsx src/data/sapTreeModel.check.ts
import { DEFAULT_SAP_TREE_CONFIG, sapTreeFoodPort, sapTreePorts } from './sapTreeModel';

let fails = 0;
const check = (label: string, cond: boolean, got?: unknown) => {
  console.log(`   ${cond ? '✅' : '❌'} ${label}${cond ? '' : `  得到 ${JSON.stringify(got)}`}`);
  if (!cond) fails++;
};
const kgc = (gs: number) => gs * 600 / 1000;
const approx = (a: number, b: number, t = 0.05) => Math.abs(a - b) <= t;

console.log('\n— 试验体52B SapTree 食物→树液模型 —');
const burger = sapTreeFoodPort('Burger')!;
check('冰霜汉堡 6000kcal/kg → 450kg 树液/周期', approx(burger.resinKgPerCycle, 450), burger);
check('冰霜汉堡满速耗 15kg/周期', approx(burger.foodKgPerCycle, 15), burger);
check('冰霜汉堡满速用完 600s 进食/吐树液预算', approx(burger.secondsPerCycleAtFullRate, 600), burger.secondsPerCycleAtFullRate);

const mealwood = sapTreeFoodPort('BasicPlantFood')!;
check('低热量食物树液上限明显更低（米虱约 81.82kg/周期）', approx(mealwood.resinKgPerCycle, 81.818, 0.01), mealwood);

const ports = sapTreePorts({ ...DEFAULT_SAP_TREE_CONFIG, foodIds: ['Burger', 'BasicPlantFood'] });
check('多食物 → 2 个输入端口', ports.inputs.length === 2, ports.inputs);
check('多食物仍只有 1 个树液输出端口', ports.outputs.length === 1 && ports.outputs[0].materialId === 'Resin', ports.outputs);
check('默认端口树液速率取所选食物上限最大值用于静态展示', approx(kgc(ports.outputs[0].rate), 450), ports.outputs[0]);

console.log(`\n${fails === 0 ? '🎉 SapTree 模型通过' : `💥 ${fails} 个断言失败`}`);
if (fails > 0) process.exit(1);
