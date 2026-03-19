"""
人机能力边界求解 — Proof of Concept
====================================

目标：用合成数据验证建模框架，产出可视化边界热力图。
依赖：pip install numpy scikit-learn matplotlib

运行：python boundary_poc.py
产出：
  1. 分段线性边界方程（人可读）
  2. 边界热力图 (boundary_heatmap.png)
  3. 约束优化推荐结果
  4. 专家先验 vs 学习权重对比
"""

import numpy as np
from sklearn.linear_model import Ridge
from scipy.optimize import minimize
import json

np.random.seed(42)

# ================================================================
# 1. 从 capability-ontology.yaml 提取的专家先验
#    （真实系统中从 YAML 读取，PoC 中硬编码）
# ================================================================

EXPERT_WEIGHTS = {
    "robot": {
        "proficiency": 0.30, "proximity": 0.20, "energy": 0.15,
        "availability": 0.15, "mode_preference": 0.10,
    },
    "human": {
        "decision_accuracy": 0.30, "response_speed": 0.20,
        "authority_match": 0.20, "cognitive_load": -0.15, "fatigue": -0.15,
    },
}

# 离散协作模式段
MODE_SEGMENTS = {
    1: {"name": "autonomous",           "x_range": (0.0, 0.1)},
    2: {"name": "supervised_report",    "x_range": (0.1, 0.3)},
    3: {"name": "human_approve_execute","x_range": (0.3, 0.5)},
    4: {"name": "human_plan_execute",   "x_range": (0.5, 0.8)},
    5: {"name": "human_remote_control", "x_range": (0.8, 1.0)},
}

SAFETY_THRESHOLD = 0.95

# ================================================================
# 2. 合成实验数据生成器
#    基于真实系统的任务类型和合理假设
# ================================================================

def generate_synthetic_experiments(n: int = 200) -> dict:
    """生成合成的 (f, x, mode, P_obj, Safety) 数据。

    模拟规律：
    - 简单任务（低 complexity）：机器自主最优，人参与反而拖慢
    - 复杂任务（高 complexity）：人参与显著提升绩效
    - 高风险任务：无人参与时安全性差
    - 认知切换高时：人参与的即时效能下降
    """
    records = []

    for _ in range(n):
        # 任务特征 f_i
        complexity = np.random.uniform(0.1, 1.0)
        urgency = np.random.choice([0.3, 0.6, 1.0], p=[0.5, 0.35, 0.15])
        risk = np.random.uniform(0.0, 1.0)
        ambiguity = np.random.uniform(0.0, 1.0)
        time_pressure = np.random.choice([0.0, 0.5, 1.0], p=[0.4, 0.4, 0.2])
        cognitive_switch = np.random.uniform(0.0, 0.8)

        # 随机选择协作模式
        mode_idx = np.random.randint(1, 6)
        x_lo, x_hi = MODE_SEGMENTS[mode_idx]["x_range"]
        x = np.random.uniform(x_lo, x_hi)

        # --- 模拟真实绩效（目标函数 P_obj）---
        # 基线：复杂任务本身更难
        base = 0.9 - 0.3 * complexity - 0.1 * urgency

        # 人类介入效应：与任务特征交互
        human_benefit = (
            + 0.4 * x * complexity      # 复杂任务中人介入有正收益
            + 0.2 * x * ambiguity        # 模糊任务中人直觉有价值
            - 0.25 * x * (1 - complexity) # 简单任务中人介入有害
            - 0.15 * x * time_pressure   # 紧迫任务中人介入拖慢速度
            - 0.2 * x * cognitive_switch  # 切换开销降低人的即时效能
        )

        # 模式跳变：不同模式段有不同基准
        mode_bonus = {1: 0.0, 2: -0.02, 3: 0.03, 4: 0.05, 5: -0.02}
        p_obj = base + human_benefit + mode_bonus[mode_idx]
        p_obj = np.clip(p_obj + np.random.normal(0, 0.05), 0, 1)

        # --- 模拟安全性（硬约束）---
        # 高风险 + 无人监管 → 安全性差
        safety = 1.0 - 0.4 * risk * (1 - x) + np.random.normal(0, 0.03)
        safety = np.clip(safety, 0, 1)

        records.append({
            "complexity": complexity, "urgency": urgency, "risk": risk,
            "ambiguity": ambiguity, "time_pressure": time_pressure,
            "cognitive_switch": cognitive_switch,
            "x": x, "mode_idx": mode_idx, "p_obj": p_obj, "safety": safety,
        })

    return records


# ================================================================
# 3. Phase A：分段岭回归
# ================================================================

FEATURE_NAMES = [
    "complexity", "urgency", "risk", "ambiguity",
    "time_pressure", "cognitive_switch",
]

def build_feature_matrix(records: list[dict], mode_idx: int) -> tuple:
    """为某模式段构建 [f, x, x*f, δ] 特征矩阵。"""
    segment = [r for r in records if r["mode_idx"] == mode_idx]
    if len(segment) < 5:
        return None, None, None

    X_parts = []
    y = []
    for r in segment:
        f = np.array([r[name] for name in FEATURE_NAMES])
        x = r["x"]
        # 特征展开：[f, x, x*f]
        phi = np.concatenate([f, [x], x * f])
        X_parts.append(phi)
        y.append(r["p_obj"])

    return np.array(X_parts), np.array(y), segment


def fit_piecewise_linear(records: list[dict]) -> dict:
    """对每个离散模式段分别做岭回归。"""
    results = {}
    n_features = len(FEATURE_NAMES)

    for mode_idx in range(1, 6):
        X, y, segment = build_feature_matrix(records, mode_idx)
        if X is None:
            print(f"  模式 {mode_idx} ({MODE_SEGMENTS[mode_idx]['name']}): 样本不足，跳过")
            continue

        model = Ridge(alpha=1.0)
        model.fit(X, y)

        alpha = dict(zip(FEATURE_NAMES, model.coef_[:n_features]))
        beta = model.coef_[n_features]  # x 的系数
        gamma = dict(zip(FEATURE_NAMES, model.coef_[n_features + 1:]))

        results[mode_idx] = {
            "mode": MODE_SEGMENTS[mode_idx]["name"],
            "alpha": alpha,
            "beta": beta,
            "gamma": gamma,
            "intercept": model.intercept_,
            "r_squared": model.score(X, y),
            "sample_count": len(segment),
            "model": model,
        }

        # 人可读的边界方程
        terms = []
        for name, coef in gamma.items():
            if abs(coef) > 0.02:
                sign = "+" if coef > 0 else ""
                terms.append(f"{sign}{coef:.3f}·{name}")
        eq = f"β={beta:.3f}, boundary: {beta:.3f} + " + " ".join(terms) + " = 0"

        print(f"  模式 {mode_idx} ({MODE_SEGMENTS[mode_idx]['name']}):")
        print(f"    R² = {model.score(X, y):.3f}, n = {len(segment)}")
        print(f"    边界方程: {eq}")
        print(f"    关键交互项: ", end="")
        for name, coef in sorted(gamma.items(), key=lambda x: abs(x[1]), reverse=True)[:3]:
            direction = "人介入↑绩效↑" if coef > 0 else "人介入↑绩效↓"
            print(f"{name}({coef:+.3f}, {direction}), ", end="")
        print()

    return results


# ================================================================
# 4. 约束优化：给定任务特征，求安全约束下的最优 x
# ================================================================

def suggest_optimal_x(
    task_features: dict,
    segment_models: dict,
    safety_model_fn,
    safety_threshold: float = 0.95,
) -> dict:
    """在 Safety ≥ T 约束下，搜索最优 (mode, x)。"""
    best = {"mode_idx": 1, "x": 0.0, "predicted_obj": -1, "predicted_safety": 0}

    for mode_idx, seg in segment_models.items():
        model = seg["model"]
        x_lo, x_hi = MODE_SEGMENTS[mode_idx]["x_range"]

        for x_candidate in np.linspace(x_lo, x_hi, 20):
            f = np.array([task_features[name] for name in FEATURE_NAMES])
            phi = np.concatenate([f, [x_candidate], x_candidate * f]).reshape(1, -1)
            pred_obj = model.predict(phi)[0]
            pred_safety = safety_model_fn(task_features, x_candidate)

            if pred_safety >= safety_threshold and pred_obj > best["predicted_obj"]:
                best = {
                    "mode_idx": mode_idx,
                    "mode_name": MODE_SEGMENTS[mode_idx]["name"],
                    "x": float(x_candidate),
                    "predicted_obj": float(pred_obj),
                    "predicted_safety": float(pred_safety),
                    "safety_feasible": True,
                }

    if best["predicted_obj"] < 0:
        best["safety_feasible"] = False
        best["warning"] = "所有候选方案均不满足安全约束"

    return best


def simple_safety_model(features: dict, x: float) -> float:
    """简易安全模型：高风险+低人参与→安全性低。"""
    risk = features.get("risk", 0.5)
    return 1.0 - 0.4 * risk * (1 - x)


# ================================================================
# 5. 边界热力图生成
# ================================================================

def generate_heatmap(segment_models: dict, output_path: str = "boundary_heatmap.png"):
    """生成 complexity × urgency 的边界热力图。"""
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        from matplotlib.colors import LinearSegmentedColormap
    except ImportError:
        print("  [跳过热力图] 需要 matplotlib: pip install matplotlib")
        return

    resolution = 50
    complexity_range = np.linspace(0.1, 1.0, resolution)
    urgency_range = np.linspace(0.1, 1.0, resolution)
    optimal_x_grid = np.zeros((resolution, resolution))

    for i, c in enumerate(complexity_range):
        for j, u in enumerate(urgency_range):
            features = {
                "complexity": c, "urgency": u, "risk": 0.5,
                "ambiguity": 0.5, "time_pressure": 0.3, "cognitive_switch": 0.2,
            }
            result = suggest_optimal_x(features, segment_models, simple_safety_model)
            optimal_x_grid[j, i] = result.get("x", 0.0)

    fig, ax = plt.subplots(1, 1, figsize=(10, 8))

    colors = ["#2196F3", "#4CAF50", "#FFEB3B", "#FF9800", "#F44336"]
    cmap = LinearSegmentedColormap.from_list("human_involvement", colors, N=256)

    im = ax.imshow(
        optimal_x_grid, extent=[0.1, 1.0, 0.1, 1.0],
        origin="lower", cmap=cmap, vmin=0, vmax=1, aspect="auto",
    )

    cbar = plt.colorbar(im, ax=ax, label="最优人类介入度 x*")
    cbar.set_ticks([0, 0.2, 0.4, 0.6, 0.8, 1.0])
    cbar.set_ticklabels(["0 自主", "0.2", "0.4 审批", "0.6", "0.8 协作", "1.0 人控"])

    # 标注模式分界线
    cs = ax.contour(
        complexity_range, urgency_range, optimal_x_grid,
        levels=[0.1, 0.3, 0.5, 0.8], colors="white", linewidths=1, linestyles="--",
    )
    ax.clabel(cs, fmt={0.1: "监督线", 0.3: "审批线", 0.5: "协作线", 0.8: "人控线"}, fontsize=9)

    # 标注典型任务
    scenarios = [
        (0.2, 0.3, "开阔巡逻\n→ 自主"),
        (0.8, 0.5, "建筑搜索\n→ 人规划"),
        (0.9, 0.9, "高危排爆\n→ 人控"),
        (0.4, 0.8, "紧急侦察\n→ 审批"),
    ]
    for cx, uy, label in scenarios:
        ax.annotate(
            label, xy=(cx, uy), fontsize=10, fontweight="bold",
            color="white", ha="center",
            bbox=dict(boxstyle="round,pad=0.3", facecolor="black", alpha=0.6),
        )

    ax.set_xlabel("任务复杂度 (complexity)", fontsize=12)
    ax.set_ylabel("任务紧迫度 (urgency)", fontsize=12)
    ax.set_title(
        "人机能力边界热力图\n"
        "（安全约束 Safety ≥ 0.95，risk=0.5, ambiguity=0.5）",
        fontsize=14,
    )
    ax.grid(True, alpha=0.2, color="white")

    plt.tight_layout()
    plt.savefig(output_path, dpi=150, bbox_inches="tight")
    print(f"  热力图已保存: {output_path}")
    plt.close()


# ================================================================
# 6. 主流程
# ================================================================

def main():
    print("=" * 60)
    print("人机能力边界 PoC — 合成数据验证")
    print("=" * 60)

    # Step 1: 生成合成数据
    print("\n[1/5] 生成合成实验数据...")
    records = generate_synthetic_experiments(n=200)
    print(f"  共 {len(records)} 条记录")
    for m in range(1, 6):
        count = sum(1 for r in records if r["mode_idx"] == m)
        print(f"  模式 {m} ({MODE_SEGMENTS[m]['name']}): {count} 条")

    # Step 2: 分段岭回归
    print("\n[2/5] 分段岭回归拟合...")
    segment_models = fit_piecewise_linear(records)

    # Step 3: 场景推荐
    print("\n[3/5] 约束优化推荐（Safety ≥ 0.95）...")
    scenarios = [
        {"name": "开阔地巡逻（简单）",
         "features": {"complexity": 0.2, "urgency": 0.3, "risk": 0.2,
                      "ambiguity": 0.1, "time_pressure": 0.0, "cognitive_switch": 0.1}},
        {"name": "建筑搜索（复杂）",
         "features": {"complexity": 0.8, "urgency": 0.5, "risk": 0.6,
                      "ambiguity": 0.7, "time_pressure": 0.3, "cognitive_switch": 0.2}},
        {"name": "高危排爆（高风险）",
         "features": {"complexity": 0.9, "urgency": 0.9, "risk": 0.95,
                      "ambiguity": 0.8, "time_pressure": 1.0, "cognitive_switch": 0.5}},
        {"name": "连续第3个任务（高切换）",
         "features": {"complexity": 0.5, "urgency": 0.4, "risk": 0.3,
                      "ambiguity": 0.3, "time_pressure": 0.5, "cognitive_switch": 0.8}},
    ]

    for s in scenarios:
        result = suggest_optimal_x(s["features"], segment_models, simple_safety_model)
        print(f"\n  场景: {s['name']}")
        print(f"    推荐: {result.get('mode_name', 'N/A')} (x={result.get('x', 0):.2f})")
        print(f"    预测绩效: {result.get('predicted_obj', 0):.3f}")
        print(f"    预测安全: {result.get('predicted_safety', 0):.3f}")
        if not result.get("safety_feasible", True):
            print(f"    ⚠️  {result.get('warning', '')}")

    # Step 4: 专家先验对比
    print("\n[4/5] 专家先验 vs 学习结果...")
    print("  capability-ontology.yaml 专家权重:")
    print(f"    robot.proficiency = {EXPERT_WEIGHTS['robot']['proficiency']}")
    print(f"    human.decision_accuracy = {EXPERT_WEIGHTS['human']['decision_accuracy']}")
    if 3 in segment_models:
        gamma = segment_models[3]["gamma"]
        print(f"  学习到的交互项 (approve 模式):")
        print(f"    γ_complexity = {gamma['complexity']:+.3f} → ", end="")
        print("复杂任务中人审批有价值" if gamma["complexity"] > 0 else "复杂任务中人审批无益")
        print(f"    γ_cognitive_switch = {gamma['cognitive_switch']:+.3f} → ", end="")
        print("切换开销确实降低人的效能" if gamma["cognitive_switch"] < 0 else "切换开销影响不显著")

    # Step 5: 热力图
    print("\n[5/5] 生成边界热力图...")
    generate_heatmap(segment_models)

    # 导出结果 JSON
    export = {
        "experiment_count": len(records),
        "segments": {
            str(k): {
                "mode": v["mode"], "r_squared": v["r_squared"],
                "beta": v["beta"],
                "gamma": {name: round(val, 4) for name, val in v["gamma"].items()},
                "sample_count": v["sample_count"],
            }
            for k, v in segment_models.items()
        },
    }
    with open("boundary_poc_result.json", "w", encoding="utf-8") as f:
        json.dump(export, f, ensure_ascii=False, indent=2)
    print(f"\n  结果已导出: boundary_poc_result.json")

    print("\n" + "=" * 60)
    print("PoC 完成。产出物:")
    print("  1. boundary_heatmap.png    — 边界热力图（可直接放入汇报）")
    print("  2. boundary_poc_result.json — 回归系数（可对接到 allocator）")
    print("  3. 控制台输出              — 场景推荐 + 边界方程")
    print("=" * 60)


if __name__ == "__main__":
    main()
