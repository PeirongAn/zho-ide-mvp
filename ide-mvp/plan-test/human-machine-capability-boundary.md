# 人机能力边界求解方案

> 目标：通过建模 + 实验迭代，求解人机协同场景中的最优任务分配边界
>
> 基础设施：HMTA Service 超图模型 + 量化分配器
>
> 关联文档：
> - [SWIMLANE-DATA-SCHEMA.md](../theia-base-ide/zho-ide-mvp/docs/SWIMLANE-DATA-SCHEMA.md) — 人机物实体数据结构与注册流程
> - [task-allocation-pipeline.md](../theia-base-ide/hmta-service/docs/task-allocation-pipeline.md) — 任务分配流水线
> - [capability-ontology.yaml](../theia-base-ide/hmta-service/configs/capability-ontology.yaml) — 能力本体配置

---

## 1. "能力边界"的定义

"人机能力边界"在数学上不是一条线，而是**任务特征空间中的一个决策面（decision surface）**——在这个面的一侧，人类介入能提升绩效；另一侧，机器自主更优。

用具体场景举例：

| 任务类型 | 决策面位置 | 最优策略 |
|---------|-----------|---------|
| 低复杂度、低风险的巡逻任务 | 边界的"机器侧" | `task_based` + `autonomous` |
| 高复杂度、需要现场判断的排爆任务 | 边界的"人类侧" | `proxy` + `human_full_control` |
| **大量落在中间地带的任务** | **待求解** | **需要实验数据确定** |

最终目标是学出一个函数：

$$最优人类介入程度 = f(任务特征,\ 操作员状态,\ 机器状态,\ 环境条件)$$

---

## 2. 现有系统的起点

HMTA Service 当前已有一个**隐式的能力边界模型**，但权重是人工设定的：

```
robot_utility  = 0.30·proficiency + 0.20·proximity + 0.15·energy + ...
human_utility  = 0.30·accuracy + 0.20·speed + 0.20·authority + ...
allocation_decision = argmax(utility)
```

**问题**：

1. 权重是固定的，无法随场景自适应
2. robot_utility 和 human_utility 的评分维度不同构，无法直接比较
3. 不知道在什么条件下 robot_utility=0.7 是否真的优于 human_utility=0.6

---

## 3. 建模框架

### 3.1 决策变量

对每个子任务 $i$，定义人类介入度：

$$x_i \in [0, 1]$$

| $x_i$ 值 | 对应协作模式 | 含义 |
|----------|-------------|------|
| $0$ | `task_based` | 完全自主 |
| $\approx 0.3$ | `partner`（人审批） | 监督式 |
| $\approx 0.7$ | `partner`（人规划路径 + 机器执行） | 协作式 |
| $1$ | `proxy` | 完全人控 |

#### 离散性问题与解决方案

> **关键问题**：$x_i$ 表面上是连续的，但实际协作模式是**离散的**——`autonomous` / `supervised_report` / `human_approve_execute` / `human_plan_execute` / `human_remote_control` 只有 5 档。将其强行视为连续实数 $[0, 1]$ 有两个问题：
>
> 1. $x=0.25$ 和 $x=0.29$ 在实际执行中映射到同一个 BT 模式，但回归模型会认为它们不同
> 2. 模式切换点（如 $x=0.3$ 从 report 跳到 approve）处的绩效不是光滑的，而是**跳变**的

**Phase A 解决方案：分段线性建模（Piecewise Linear）**

不使用全局连续 $x$，而是对每个离散模式段分别建模：

$$P_i = \begin{cases} \alpha_1^\top \mathbf{f}_i + \beta_1 \cdot x_i + \gamma_1^\top(x_i \cdot \mathbf{f}_i) & x_i \in [0, 0.1) & \text{(autonomous)} \\ \alpha_2^\top \mathbf{f}_i + \beta_2 \cdot x_i + \gamma_2^\top(x_i \cdot \mathbf{f}_i) & x_i \in [0.1, 0.3) & \text{(supervised)} \\ \alpha_3^\top \mathbf{f}_i + \beta_3 \cdot x_i + \gamma_3^\top(x_i \cdot \mathbf{f}_i) & x_i \in [0.3, 0.5) & \text{(approve)} \\ \alpha_4^\top \mathbf{f}_i + \beta_4 \cdot x_i + \gamma_4^\top(x_i \cdot \mathbf{f}_i) & x_i \in [0.5, 0.8) & \text{(plan\_execute)} \\ \alpha_5^\top \mathbf{f}_i + \beta_5 \cdot x_i + \gamma_5^\top(x_i \cdot \mathbf{f}_i) & x_i \in [0.8, 1.0] & \text{(remote\_control)} \end{cases}$$

每段内 $x$ 的微小变化反映同一模式下介入深度的差异（如 approve 模式中审批粒度的不同），段间允许绩效跳变。

**Phase B 解决方案：分类核函数（Categorical Kernel）**

在 GP 中，$x$ 的离散部分用**分类核**处理，而非标准的 RBF/Matern 核。具体做法是将输入 $\mathbf{z} = [\mathbf{f}, x]$ 分为两部分：

$$k(\mathbf{z}, \mathbf{z}') = k_{\text{Matern}}(\mathbf{f}, \mathbf{f}') \times k_{\text{Cat}}(m, m')$$

- $k_{\text{Matern}}$：对连续特征 $\mathbf{f}$ 使用标准核
- $k_{\text{Cat}}(m, m')$：对离散模式 $m \in \{1,...,5\}$ 使用分类核，其核矩阵是一个 $5 \times 5$ 的可学习对称正定矩阵，自动学出模式间的"相似度"

这种混合核让 GP 自然处理"模式内连续 + 模式间离散"的结构

### 3.2 任务特征向量

对每个子任务 $i$，提取特征：

$$\mathbf{f}_i = [c_i,\ u_i,\ r_i,\ d_i,\ s_i,\ \delta_i,\ ...]$$

| 符号 | 含义 | 来源 |
|------|------|------|
| $c_i$ | 任务复杂度 | 所需能力数、依赖深度 |
| $u_i$ | 紧迫度 | priority 映射（critical=1, urgent=0.6, normal=0.3） |
| $r_i$ | 风险等级 | safety_check 相关 |
| $d_i$ | 决策模糊度 | 环境不确定性、信息完备度 |
| $s_i$ | 时空约束 | 是否需要实时反应 |
| $\delta_i$ | **认知切换开销** | 当前任务与操作员上一任务的上下文差异 |

#### 认知切换开销 $\delta_i$

人从一个任务切换到另一个任务时存在**认知重构成本**（task-switching cost）。心理学研究表明，切换后的前 30~60 秒内决策准确率和响应速度会显著下降。

$$\delta_i = 1 - \text{sim}(\text{context}_{i}, \text{context}_{i-1})$$

其中 $\text{sim}$ 是上下文相似度函数，可用以下维度计算：

| 维度 | 计算方式 | 数据来源 |
|------|---------|---------|
| 能力差异 | $1 - \frac{|\text{cap}_i \cap \text{cap}_{i-1}|}{|\text{cap}_i \cup \text{cap}_{i-1}|}$（Jaccard距离） | `task_plan.required_capabilities` |
| 空间距离 | 两个任务目标位置的归一化欧氏距离 | `task.target_position` |
| 时间间隔 | 上一任务完成到当前任务分配的时间差（归一化） | `ProfilerPublisher` 时间戳 |
| 协作模式跳变 | 上一任务 $x_{i-1}$ 与当前 $x_i$ 的差值绝对值 | `allocation_trace` |

**影响建模**：$\delta_i$ 在绩效模型中产生的效应是：切换开销高时，人类介入的**即时效能**大幅下降，但随时间恢复。这意味着：

- $\delta_i$ 大且 $s_i$（时空约束）紧时，应降低 $x_i$（让机器先顶上，给人缓冲时间）
- $\delta_i$ 大但 $s_i$ 宽松时，仍可使用高 $x_i$，但需预留切换缓冲期

### 3.3 绩效模型（需要学习的核心）

#### 方案 A：线性模型（冷启动用）

假设每个子任务的绩效是线性模型：

$$P_i = \underbrace{\alpha^\top \mathbf{f}_i}_{\text{任务固有难度}} + \underbrace{\beta \cdot x_i}_{\text{人类介入的基准效应}} + \underbrace{\gamma^\top (x_i \cdot \mathbf{f}_i)}_{\text{交互项（关键）}} + \epsilon$$

**交互项 $\gamma$ 是核心**——它编码了"人类介入对不同类型任务的边际收益"：

| 交互系数 | 若 > 0 | 若 < 0 |
|---------|--------|--------|
| $\gamma_{\text{complexity}}$ | 高复杂任务中，人类介入越多绩效越好 | 简单任务中，人类介入反而添乱 |
| $\gamma_{\text{urgency}}$ | 紧急任务中，人类判断力有价值 | 紧急任务中，人类介入拖慢速度 |
| $\gamma_{\text{risk}}$ | 高风险任务需要人类监管 | — |
| $\gamma_{\text{ambiguity}}$ | 模糊情境中人类直觉有优势 | 确定性任务中人类判断无附加值 |

**线性模型的局限**：线性模型适合 20~30 组实验的冷启动阶段快速得到粗略边界，但存在根本性缺陷：

1. **断崖效应**：人类绩效在认知过载时不是线性衰减而是突然崩塌，线性模型会将断崖"抹平"，恰好在最需要精确的临界区域失准
2. **任务耦合**：线性模型假设子任务独立，但操作员处理任务 A 后在任务 B 上的表现会下降
3. **数据效率低**：线性回归需要大量数据才能可靠估计交互项系数

因此线性模型应作为**先验 / 热启动**，而非最终求解器。

#### 方案 B：高斯过程 + 贝叶斯优化（推荐的核心求解框架）

本问题的本质是：有一个**昂贵的黑箱函数**（每次人机协同实验成本高），目标是用**尽可能少的实验次数**找到**最优分配策略**。这正是贝叶斯优化的标准应用场景。

**代理模型**：用高斯过程（GP）拟合绩效曲面：

$$P \sim \mathcal{GP}\big(m(\mathbf{z}),\ k(\mathbf{z}, \mathbf{z}')\big)$$

其中输入 $\mathbf{z}_i = [\mathbf{f}_i,\ x_i,\ a_{\text{spent}},\ \text{fatigue}]$，包含任务特征、人类介入度和操作员状态。

- $m(\mathbf{z})$：均值函数，可以用方案 A 的线性模型做先验（线性回归在这里变成 GP 的**先验**而不是全部）
- $k(\mathbf{z}, \mathbf{z}')$：核函数（推荐 Matern 5/2），自动捕捉非线性和断崖效应

**采集函数**自动平衡探索与利用：
- **Exploitation**：在已知绩效高的区域加密采样
- **Exploration**：在不确定性大的区域补充实验

这意味着**不需要手动设计实验组**——算法会自动指示"下一次实验应该用 `partner` 模式跑一个中等复杂度的侦察任务，因为那个区域不确定性最大。"

**边界提取**：GP 拟合出绩效曲面后，边界是 $\frac{\partial \mathbb{E}[P]}{\partial x} = 0$ 的等值面。与线性模型不同，该面可以是**弯曲的**。

**方案对比**：

| 维度 | 分段线性回归（Phase A） | 约束 GP + 分类核（Phase B） |
|------|----------------------|--------------------------|
| 绩效曲面形状 | 每段线性，段间允许跳变 | 可拟合任意非线性曲面 |
| 离散模式处理 | 分段建模，尊重模式边界 | 分类核自动学习模式相似度 |
| 断崖效应 | 段间跳变部分捕捉 | 自然捕捉（非参数模型） |
| 安全约束 | 约束 QP 硬约束 | Constrained GP 硬约束 |
| 数据效率 | 需要每段足够样本 | 专家先验 + 少量实验即可启动 |
| 小样本鲁棒性 | 岭回归正则化 | 专家均值先验回退到 ontology 权重 |
| 不确定性估计 | 仅点估计 | 均值 + 方差的完整分布 |
| 实验设计 | 需人为设计实验组 | 约束采集函数**自动决定**且保证安全 |
| 边界形状 | 分段超平面 | 任意曲面 |
| 计算成本 | 极低 | 中等（$O(n^3)$，$n$=实验次数） |
| 适用数据量 | 每段 10+ 组 | 30~100 组最合适 |

### 3.4 约束条件 → 硬约束与目标函数的拆分

> **关键设计决策**：传统做法是把所有指标加权求和为单一绩效 $P$，但安全性和资源限制**不应参与加权**——它们是**硬约束**，违反了就不可接受，不存在"用更高效率换取更低安全"的 trade-off。

将绩效指标拆分为两类：

| 类型 | 指标 | 角色 | 处理方式 |
|------|------|------|---------|
| **目标函数** | 时间效率、任务完成率、人类负荷 | 越大越好 | $\max$ |
| **硬约束** | 安全性 $\geq T_{\text{safety}}$、资源消耗 $\leq B_{\text{resource}}$、注意力 $\leq B_{\text{attention}}$ | 必须满足 | 不等式约束 |

具体约束列表：

1. **安全约束**（不可违反）：

$$\text{Safety}_i(x_i, \mathbf{f}_i) \geq T_{\text{safety}}$$

其中 $T_{\text{safety}}$ 是安全阈值（如 0.95）。高风险任务 ($r_i > \theta_{\text{critical}}$) 额外要求 $x_i \geq x_{\min}$。

2. **注意力预算**：

$$\sum_{i} a(x_i) \leq B_{\text{attention}}$$

3. **设备兼容**：$x_i > \theta_{\text{partner}}$ 要求操作员有 `tap_command` 通道

4. **资源约束**：

$$\sum_{i} \text{battery\_cost}_i(x_i) \leq B_{\text{battery}}$$

### 3.5 优化目标 — 约束性优化

$$\max_{\mathbf{x}} \sum_{i} P^{\text{obj}}_i(\mathbf{f}_i, x_i) \quad \text{s.t.} \quad \begin{cases} \text{Safety}_i \geq T_{\text{safety}} & \forall i \\ \sum_i a(x_i) \leq B_{\text{attention}} \\ \text{设备兼容} \\ \text{资源约束} \end{cases}$$

其中 $P^{\text{obj}}$ 只包含目标类指标（时间效率 + 完成率 + 人类负荷），安全性和资源不参与加权。

**求解器选择**：

- Phase A（线性约束 + 线性/二次目标）→ **约束 QP**（scipy.optimize 或 cvxpy）
- Phase B（非线性约束 + 非线性目标）→ **约束高斯过程（Constrained GP）**

Constrained GP 的关键区别：不仅对 $P^{\text{obj}}$ 建 GP 代理，还对 $\text{Safety}(\cdot)$ 建独立的 GP 代理，采集函数在推荐下一次实验时同时考虑"预期绩效高"和"满足安全约束的概率大"：

$$\text{acquisition}(\mathbf{x}) = \text{EI}(P^{\text{obj}}) \times \Pr[\text{Safety} \geq T_{\text{safety}}]$$

这确保了边界求解**永远不会为追求效率而牺牲安全**

---

## 4. 通过实验求解参数

### 4.1 Phase A：线性回归冷启动（20~30 组实验）

**目标**：用最少的实验快速得到粗略边界，替换固定权重。

**实验设计**：刻意选择非最优分配来扫描边界：

| 实验组 | 同一任务 | 分配策略 | 目的 |
|--------|---------|---------|------|
| A | 巡逻任务 | $x=0$（纯自主） | 基线 |
| B | 巡逻任务 | $x=0.3$（人审批） | 人是否有帮助 |
| C | 巡逻任务 | $x=0.7$（人规划路径） | 过度介入是否有害 |

对每种任务类型做类似扫描，收集 $(f_i, x_i, P_i)$ 三元组。

**参数回归**（分段岭回归）：

采用分段线性建模（见 3.1），对每个离散模式段 $m$ 分别回归：

$$\hat{\mathbf{w}}_m = \arg\min_{\mathbf{w}} \sum_{k \in \text{segment}_m} \left( P_k - \mathbf{w}^\top \phi(\mathbf{f}_k, x_k) \right)^2 + \lambda \|\mathbf{w}\|^2$$

其中 $\phi(\mathbf{f}, x) = [\mathbf{f},\ x,\ x \cdot \mathbf{f},\ \delta]$ 是特征展开（$\delta$ 为认知切换开销）。

**约束性优化求解**（见 3.5）：Phase A 的约束 QP 形式：

$$\max_{\mathbf{x}} \sum_i P^{\text{obj}}_i \quad \text{s.t.} \quad \text{Safety}_i \geq T_{\text{safety}},\ \sum_i a(x_i) \leq B_{\text{attention}},\ \text{设备兼容}$$

用 `scipy.optimize.minimize` 或 `cvxpy` 求解。

**提取线性边界**：在每个模式段内，令人类介入的边际收益为零：

$$\frac{\partial P_m}{\partial x} = \beta_m + \gamma_m^\top \mathbf{f} = 0 \quad \Rightarrow \quad \gamma_{m,1} f_1 + \gamma_{m,2} f_2 + ... = -\beta_m$$

- 面的一侧（$\beta_m + \gamma_m^\top \mathbf{f} > 0$）：在该模式下增加介入有正收益 → 考虑升档
- 面的另一侧（$\beta_m + \gamma_m^\top \mathbf{f} < 0$）：在该模式下增加介入有负收益 → 考虑降档

**价值**：分段模型比全局连续回归更准确地捕捉模式切换处的绩效跳变，且结果直接作为 Phase B 的分段均值先验。

### 4.2 Phase B：约束 GP + 贝叶斯优化精细求解（30~100 组实验）

**目标**：用约束高斯过程（Constrained GP）精确求解非线性边界，在安全硬约束下最大化绩效目标。

#### 4.2.1 专家先验均值函数（小样本鲁棒性）

> **关键设计**：数据量少于 100 条的初期，GP 不应从零均值开始，否则在未观测区域会退化为随机猜测。

GP 的均值函数 $m(\mathbf{z})$ 使用两层先验：

$$m(\mathbf{z}) = \underbrace{m_{\text{linear}}(\mathbf{z})}_{\text{Phase A 分段线性模型}} + \underbrace{m_{\text{expert}}(\mathbf{z})}_{\text{capability-ontology.yaml 专家权重}}$$

- **Phase A 先验**：如果已有 Phase A 的分段线性结果，直接作为 GP 均值先验
- **专家先验**：如果 Phase A 还未完成或数据不足，则从 `capability-ontology.yaml` 的 `utility_weights` 构造初始均值函数

```python
def expert_mean_function(z):
    """从 capability-ontology.yaml 构造专家先验均值。"""
    f, x, mode = z.features, z.involvement, z.mode
    # 基于现有 utility_weights 的专家经验
    w = ontology.utility_weights
    expert_p = (
        w["robot"]["proficiency"] * robot_prof
        + w["human"]["decision_accuracy"] * human_acc * x
        - w["human"]["cognitive_load"] * cog_load * x
    )
    return expert_p
```

**效果**：在没有实验数据的区域（如从未尝试过的任务类型），模型会回退到专家经验值，而非给出无意义的零均值预测。随着数据积累，GP 后验自动偏离先验、逼近真实绩效。

#### 4.2.2 混合核函数（处理离散 $x$）

$$k(\mathbf{z}, \mathbf{z}') = k_{\text{Matern}_{5/2}}(\mathbf{f}, \mathbf{f}') \times k_{\text{Cat}}(m, m') \times k_{\text{RBF}}(\mathbf{s}, \mathbf{s}')$$

- $k_{\text{Matern}}$：对连续任务特征 $\mathbf{f}$（含 $\delta$ 认知切换）
- $k_{\text{Cat}}$：对离散协作模式 $m \in \{1,...,5\}$（可学习的 $5 \times 5$ 核矩阵）
- $k_{\text{RBF}}$：对连续操作员状态 $\mathbf{s}$（fatigue, cognitive_load）

#### 4.2.3 约束 GP 求解

建两个独立的 GP 代理：

| GP | 建模目标 | 输出 |
|---|---------|------|
| $\text{GP}_{\text{obj}}$ | 绩效目标 $P^{\text{obj}}$ | 均值 + 方差 |
| $\text{GP}_{\text{safety}}$ | 安全性 $\text{Safety}(\cdot)$ | 满足阈值的概率 |

约束采集函数：

$$\text{acquisition}(\mathbf{x}) = \text{EI}_{\text{obj}}(\mathbf{x}) \times \Pr[\text{GP}_{\text{safety}}(\mathbf{x}) \geq T_{\text{safety}}]$$

**迭代循环**：

```
┌──────────────────────────────────────────────────────┐
│  1. 双 GP 用已有数据拟合绩效曲面 + 安全曲面            │
│  2. 约束采集函数选择下一次实验                          │
│     - 高不确定性区域 → 探索（Exploration）              │
│     - 高预测绩效 × 高安全概率 → 利用（Exploitation）    │
│     - 安全不确定区域 → 优先探索（Safety-first）         │
│  3. 执行实验，收集 (f, x, P_obj, Safety)              │
│  4. 更新双 GP → 回到 1                                │
└──────────────────────────────────────────────────────┘
```

**边界提取**：在满足 $\Pr[\text{Safety} \geq T] > 0.95$ 的区域内，寻找 $\frac{\partial \mathbb{E}[P^{\text{obj}}]}{\partial x} = 0$ 的等值面。

**价值**：
1. 找到线性模型无法发现的断崖区域和非线性效应
2. 边界求解过程**永远不会推荐不安全的实验**
3. 在数据稀疏区域回退到专家经验，避免随机猜测
4. 自然处理离散协作模式，无需强行连续化

### 4.3 Phase C：上下文老虎机在线持续学习（持续积累）

**目标**：从"离线实验 → 更新模型"演进到"每次真实任务都是一次学习机会"。

**框架**：上下文老虎机（Contextual Bandit）

- **上下文（Context）**：任务特征 $\mathbf{f}_i$ + 操作员当前状态
- **臂（Arm）**：可选的人类介入度 $x_i$（离散化为几个档位，或连续空间）
- **奖励（Reward）**：任务绩效 $P_i$
- 每次任务执行后立即更新模型参数

**价值**：操作员换人、环境变化、设备升级时，边界自动漂移适应，无需重新跑实验。

---

## 5. 与现有 IDE 系统的完整对接

### 5.1 实体数据模型映射

当前 IDE 已有完整的人-机-物注册与状态更新链路（参见 SWIMLANE-DATA-SCHEMA.md），边界求解方案的每一个输入变量都能从现有数据中提取。

#### 人类操作员 — 注册 + 运行态

```
UE 注册 (zho/entity/registry)              状态上报 (zho/entity/{id}/state)
┌──────────────────────────┐               ┌──────────────────────────────┐
│ entity_id: "operator-01" │               │ cognitive_load: 0.3          │ ← 认知负荷
│ category: ENTITY_HUMAN   │               │ fatigue_level: 0.1           │ ← 疲劳度
│ human_role: ROLE_OPERATOR │               │ current_task_count: 1        │ ← 当前任务数
│ metadata.profile:        │               │ device_status: [             │ ← 设备实时状态
│   "operator-01"          │               │   {device_id:"ring_01",      │
└─────────┬────────────────┘               │    status:"online",          │
          │                                │    battery: 0.90},           │
          ▼                                │   {device_id:"glove_01",     │
  human-profiles.yaml 补全                  │    status:"offline",         │
  ┌────────────────────────┐               │    battery: 0.0}             │
  │ devices: [ring, xr,    │               │ ]                            │
  │   glove]               │               │ skill_level: SKILL_EXPERT    │
  │ cognitive_profile:     │               │ pose: {x, y, z}              │
  │   decision_accuracy:   │               └──────────────────────────────┘
  │     0.85               │
  │   avg_response_sec: 8  │
  │   max_concurrent: 3    │
  └────────────────────────┘
```

**映射到模型输入**：

| 模型变量 | 数据来源 | Zenoh 字段 |
|---------|---------|-----------|
| 操作员决策准确率 | `human-profiles.yaml → cognitive_profile.decision_accuracy` | 静态配置，运行态可由反馈修正 |
| 操作员响应速度 | `human-profiles.yaml → cognitive_profile.avg_response_sec` | 静态配置，运行态可统计实际响应时间 |
| 认知负荷（实时） | `zho/entity/{id}/state → cognitive_load` | 0.0~1.0 |
| 疲劳度（实时） | `zho/entity/{id}/state → fatigue_level` | 0.0~1.0 |
| 当前任务数 | `zho/entity/{id}/state → current_task_count` | integer |
| 设备可用性 | `zho/entity/{id}/state → device_status[].status` | online/offline per device |
| 可用交互通道 | 超图推导：设备在线 → 提供通道 → 解锁能力 | `EffectiveCapabilityResolver` |
| 权限等级 | `human-profiles.yaml → authority_level` | operator/commander |

#### 机器实体 — 注册 + 运行态

```
UE 注册 (zho/entity/registry)              状态上报 (zho/entity/{id}/state)
┌──────────────────────────┐               ┌──────────────────────────────┐
│ entity_id: "dog1"        │               │ state: ELS_IDLE / ELS_MOVING │ ← 生命周期状态
│ category: ENTITY_MACHINE │               │ battery: 0.95                │ ← 电量
│ structured_capabilities: │               │ pose: {x, y, z}              │ ← 位置
│   [{id:"follow_by_path", │               │ sensor_status:               │ ← 传感器
│     mode:"autonomous",   │               │   {lidar:"OK",camera:"OK"}  │
│     proficiency: 1.0}]   │               └──────────────────────────────┘
│ constraints:             │
│   {max_speed: 200,       │
│    max_payload: 10,      │
│    max_climb: 30}        │
└──────────────────────────┘
```

**映射到模型输入**：

| 模型变量 | 数据来源 | Zenoh 字段 |
|---------|---------|-----------|
| 能力熟练度 | 超图 `has_capability` 边权重 | `structured_capabilities[].proficiency` |
| 电量 | `zho/entity/{id}/state → battery` | 0.0~1.0 |
| 可用性 | `zho/entity/{id}/state → state` | IDLE=1.0, 其他=0.2 |
| 距目标距离 | `zho/entity/{id}/state → pose` vs 任务目标位置 | 欧氏距离归一化 |
| 操作模式 | `structured_capabilities[].mode` | autonomous/supervised/remote_control |
| 物理约束 | 注册 `constraints` | max_speed, max_payload, max_climb |

#### 从属设备 — 设备状态影响人类能力

```
UE 设备注册                          人类状态中的设备摘要
┌────────────────────┐              ┌─────────────────────────────┐
│ entity_id: "xr_01" │              │ device_status: [            │
│ category: OBJECT   │              │   {device_id: "ring_01",    │
│ metadata.owner:    │              │    status: "online",        │
│   "operator-01"    │              │    battery: 0.90},          │
│ metadata.device_   │              │   {device_id: "glove_01",   │
│   type: xr_glasses │              │    status: "offline",       │ ← 手套离线
└────────────────────┘              │    battery: 0.0}            │
                                    │ ]                           │
                                    └──────────┬──────────────────┘
                                               │
                                               ▼
                                    EffectiveCapabilityResolver
                                    ┌─────────────────────────────┐
                                    │ glove offline →             │
                                    │   失去 gesture_control      │
                                    │   失去 hand_tracking        │
                                    │   失去 force_feedback       │
                                    │ → 丢失 path_planning 能力   │
                                    │ → 丢失 remote_operate 能力  │
                                    │ → 协作模式从 proxy 降级为    │
                                    │   partner                   │
                                    └─────────────────────────────┘
```

**关键**：设备状态变化会实时改变人类的有效能力集，进而影响可用的协作模式范围。这意味着模型输入 $\mathbf{z}$ 中的操作员能力不是静态的，而是随设备状态动态变化的。

### 5.2 任务特征提取映射

任务特征 $\mathbf{f}_i$ 从 Generation 流水线的中间产物中提取：

| 特征 $f$ | 提取来源 | 计算方式 |
|----------|---------|---------|
| 复杂度 $c_i$ | `task_plan → subtask.required_capabilities` | `len(required_capabilities)` + 依赖深度 |
| 紧迫度 $u_i$ | `task_plan → subtask.priority` | critical=1.0, urgent=0.6, normal=0.3 |
| 风险等级 $r_i$ | `task_context → risk_level` + `safety_check` | 高风险区域/关键目标=1.0 |
| 决策模糊度 $d_i$ | `environment → zones[].explored` | 未探索区域=高, 已探索=低 |
| 时空约束 $s_i$ | `task_plan → subtask.termination` | 有时间限制=1.0, 无=0.0 |
| 需人类输入 $h_i$ | `ontology.needs_human_input(cap)` | 能力参数 source 含 "human" 且无预设=1.0 |
| 认知切换 $\delta_i$ | `allocation_trace` 上一任务 + 当前任务 | $1 - \text{Jaccard}(\text{cap}_i, \text{cap}_{i-1})$ + 空间距离 + 时间间隔 + 模式跳变 |

### 5.3 人类介入度 $x_i$ 的具体映射

$x_i$ 不是抽象值，而是直接映射到 allocator 输出的 `interaction` 块：

| $x_i$ 区间 | `interaction.collaboration` | `interaction.bt_pattern` | 实际含义 |
|-----------|---------------------------|------------------------|---------|
| $[0, 0.1)$ | `task_based` | `autonomous` | 机器自主执行，无人参与 |
| $[0.1, 0.3)$ | `task_based` | `supervised_report` | 机器执行完毕后向人汇报 |
| $[0.3, 0.5)$ | `partner` | `human_approve_execute` | 人先审批，机器再执行 |
| $[0.5, 0.8)$ | `partner` | `human_plan_execute` | 人在 Minimap 规划路径，机器跟随 |
| $[0.8, 1.0]$ | `proxy` | `human_remote_control` | 人通过 XR+手套直接操控机器 |

### 5.4 绩效数据采集链路

```
                    ┌─ 设计态（Generation Pipeline）─────────────────────────────┐
                    │                                                            │
                    │  allocation_trace → 记录每个子任务的 (f_i, x_i)            │
                    │  {subtask_id, robot_candidates, human_supervisor,           │
                    │   collaboration, bt_pattern, attention_cost,                │
                    │   robot_scores: [{entity_id, total}]}                      │
                    │                                                            │
                    └────────────────────────────────────────────────────────────┘
                                            │
                                            ▼
                    ┌─ 运行态（Execution Engine）────────────────────────────────┐
                    │                                                            │
                    │  每 tick 采集:                                              │
                    │  ┌─────────────────────────────────────────────────────┐   │
                    │  │ SnapshotPublisher → zho/bt/execution/tick           │   │
                    │  │   每个 BT 节点的 status (SUCCESS/FAILURE/RUNNING)    │   │
                    │  │                                                     │   │
                    │  │ ProfilerPublisher → 甘特图数据                       │   │
                    │  │   每个子任务的 start_time, end_time, duration        │   │
                    │  │                                                     │   │
                    │  │ BlackboardSync → 实体运行态                          │   │
                    │  │   entities/{id}/status, position, battery           │   │
                    │  │   cognitive_load, fatigue_level (人类)               │   │
                    │  └─────────────────────────────────────────────────────┘   │
                    │                                                            │
                    │  事件采集（SwimLane entries 同源）:                          │
                    │  ┌─────────────────────────────────────────────────────┐   │
                    │  │ state_change → 机器状态转换 (IDLE→MOVING→IDLE)      │   │
                    │  │ human_action → 操作员审批/路径提交/拒绝              │   │
                    │  │ waypoint_reached → 到达路径点                       │   │
                    │  │ low_battery / obstacle → 异常事件                   │   │
                    │  └─────────────────────────────────────────────────────┘   │
                    │                                                            │
                    └────────────────────────────────────────────────────────────┘
                                            │
                                            ▼
                    ┌─ 任务完成后（Feedback）────────────────────────────────────┐
                    │                                                            │
                    │  AllocationFeedbackV2 (proto):                             │
                    │  {task_id, step_id, entity_id,                             │
                    │   outcome_success: bool,                                   │
                    │   actual_duration_ms: float,                               │
                    │   failure_reason: string}                                  │
                    │                                                            │
                    │  → 汇总为绩效三元组: (f_i, x_i, P_i)                      │
                    │                                                            │
                    └────────────────────────────────────────────────────────────┘
```

### 5.5 绩效指标的具体数据源

| 指标 | 计算方式 | 数据源 |
|------|---------|-------|
| 任务完成率 | 成功子任务数 / 总子任务数 | `AllocationFeedbackV2.outcome_success` 按 task_id 聚合 |
| 时间效率 | 1 - (actual_duration / expected_duration) | `ProfilerPublisher` 甘特图数据 vs `task_plan.termination` |
| 安全性 | 1 - (安全事件数 / 总操作数) | SwimLane `obstacle` + `low_battery` 事件计数 |
| 资源效率 | 实际电量消耗 / 预估消耗 | `zho/entity/{id}/state → battery` 首末差值 |
| 人类负荷 | 1 - (实际注意力 / 预算) | `allocator → attention_summary` + 实际 `cognitive_load` 变化 |
| 响应质量 | 人类响应是否导致任务成功 | `ResponseResolver` 记录 + 对应子任务的 `outcome_success` |

### 5.6 模型反馈回路 — 学习结果如何回写系统

```
学习结果
    │
    ├─── ① 更新 utility_weights ────────────────────────────────────────┐
    │    capability-ontology.yaml:                                       │
    │      utility_weights.robot.proficiency: 0.30 → 0.28 (学习值)      │
    │      utility_weights.human.decision_accuracy: 0.30 → 0.35         │
    │    → allocator_node() 下次分配时自动使用新权重                       │
    │                                                                    │
    ├─── ② 更新 has_capability 边权重 ──────────────────────────────────┐
    │    超图 HyperGraph:                                                │
    │      hc_dog1_patrol → weight: 1.0 → 0.92 (实际表现不如预期)        │
    │      hc_operator-01_path_planning → weight: 0.9 → 0.95            │
    │    → compute_robot_utility / compute_human_utility 评分更准确       │
    │                                                                    │
    ├─── ③ 更新 collaboration_modes 阈值 ───────────────────────────────┐
    │    capability-ontology.yaml:                                       │
    │      partner.attention_cost_base: 0.15 → 0.12 (实际消耗更低)       │
    │    → allocator 注意力预算分配更精确                                  │
    │                                                                    │
    └─── ④ 更新 GP / Bandit 模型参数 ──────────────────────────────────┐
         hmta-service/models/:                                           │
           gp_model.pkl / bandit_policy.pkl                              │
         → 下次分配时 allocator 可查询 GP 推荐的最优 x_i                  │
```

### 5.7 模块级对接汇总

| 现有模块 | 位置 | 当前角色 | 演进方向 |
|---------|------|---------|---------|
| `utility.py` 固定权重 | hmta-service/app/capability/ | 人工配置的评分权重 | → 从实验数据学习的权重 |
| `bayesian_update()` | hmta-service/app/capability/utility.py | 占位函数 | → Phase A: 岭回归; Phase B: GP 更新; Phase C: Bandit 更新 |
| `AllocationFeedbackV2` | protocol/proto/sub/allocation.proto | 已定义但未实现采集 | → 每次任务完成后发布到 `zho/allocation/{taskId}/feedback` |
| `allocation_trace` | allocator_node() 输出 | 记录分配决策 | → 持久化存储，作为 $(f_i, x_i)$ 的来源 |
| `capability-ontology.yaml` | hmta-service/configs/ | 静态配置 | → 学习结果的持久化存储 |
| `has_capability` 边权重 | HyperGraph | 注册时固定 | → 运行态根据反馈修正 proficiency |
| `EffectiveCapabilityResolver` | hmta-service/app/capability/ | 设备→通道→能力推导 | → 不变，但设备状态变化触发 $\mathbf{z}$ 重算 |
| `SnapshotPublisher` | hmta-service/app/execution/trace/ | 实时节点状态 | → 增加绩效指标采集 |
| `ProfilerPublisher` | hmta-service/app/execution/trace/ | 甘特图数据 | → 增加子任务耗时统计，输出到反馈 |
| SwimLane entries | zho-ide-mvp NodePanelWidget | 事件时间线展示 | → 同源数据用于安全事件/异常计数 |
| `human-profiles.yaml` | hmta-service/configs/ | 静态认知画像 | → Phase C: 动态画像，decision_accuracy 等按实际表现更新 |

---

## 6. 需要注意的陷阱

### 6.1 非线性效应

现实中绩效曲线不是线性的——人类在认知过载时绩效会**突然崩塌**（cliff effect），而不是线性下降。

**解决办法**：Phase A 用分段线性建模（见 3.1）在模式切换点允许跳变；Phase B 的 GP + 分类核天然支持非线性和离散跳变，彻底解决此问题。

### 6.2 分配影响观测（内生性 / 选择偏差）

如果只看历史数据，"人参与时绩效好"可能只是因为本来就把难任务分给了人——这是经典的**选择偏差**。

**解决办法**：阶段一的探索实验必须有**随机化或对照组**，不能只看历史数据。

### 6.3 操作员状态是动态的

同一个操作员在任务序列的第 1 个和第 10 个任务时，$x_i$ 的边际收益完全不同（疲劳、注意力消耗）。

当前 `attention_budget` 是静态的，实际上应该是关于时间和已分配任务数的衰减函数。这意味着 $\gamma$ 本身也应该是操作员状态的函数。

**解决办法**：引入认知切换开销 $\delta_i$（见 3.2）和操作员状态 $\mathbf{s}$ 作为 GP 输入维度，让模型自动学到"疲劳时人类介入效益下降"的非线性效应。

### 6.4 协作不是零和的

$x_i$ 不一定是"人多一点机器就少一点"。在 `partner` 模式下，人和机器做不同的事（人规划、机器执行），总绩效可能**超过两者单独之和**。

建模时需要考虑**协作增益项**，而不只是线性插值。分类核函数（见 4.2.2）让 GP 自动学出不同协作模式之间的"相似度"矩阵，从而捕捉超线性增益。

### 6.5 安全性不可交易

绝不能出现"效率提高 20% 但安全降低 5%"的优化结果——安全是硬约束，不是目标函数的一个维度。

**解决办法**：约束性优化框架（见 3.4~3.5）将安全性从加权求和中剥离，作为不等式约束处理。Constrained GP（见 4.2.3）确保采集函数只推荐满足安全约束的实验。

### 6.6 小样本下的先验退化

在数据量 < 50 条的初期，GP 如果从零均值开始，未观测区域的预测会退化为无意义的噪声。

**解决办法**：使用 `capability-ontology.yaml` 的专家权重作为 GP 均值先验（见 4.2.1），在无数据区域回退到专家经验。随着数据积累，后验自动替代先验。

---

## 7. 推荐演进路线

```
Phase A: 线性回归冷启动               Phase B: GP + 贝叶斯优化            Phase C: 上下文老虎机
─────────────────────               ───────────────────────            ─────────────────────
20~30 组手动设计的实验                30~100 组自动设计的实验              每次真实任务持续学习
线性边界（超平面）                     非线性边界（曲面）                   自适应漂移边界
替换 utility_weights 固定权重          发现断崖区域和非线性效应              操作员/环境变化自动适应
输出 → Phase B 的 GP 先验             输出 → Phase C 的初始策略             输出 → 实时最优分配
```

**Phase A** 可以直接在仿真环境中做——反复跑不同分配策略的任务，用 `AllocationFeedbackV2` 收集绩效数据，然后离线回归一次权重。这就已经比当前的固定权重好很多，且结果直接作为后续阶段的热启动先验。

---

## 8. 绩效度量指标设计

为了支撑上述实验，需要定义可量化的绩效指标：

**目标函数指标**（参与优化的 $P^{\text{obj}}$）：

| 指标 | 计算方式 | 权重建议 | 数据源 |
|------|---------|---------|-------|
| 任务完成率 | 成功子任务数 / 总子任务数 | 0.40 | `AllocationFeedbackV2.outcome_success` |
| 任务完成时间 | 1 - actual_duration / expected_duration | 0.35 | `ProfilerPublisher` 甘特图 |
| 人类负荷 | 1 - (实际注意力消耗 / 注意力预算) | 0.25 | `cognitive_load` 变化 + `attention_summary` |

$$P^{\text{obj}}_i = 0.40 \cdot \text{completion} + 0.35 \cdot \text{time\_eff} + 0.25 \cdot (1 - \text{human\_load})$$

**硬约束指标**（不参与加权，作为不等式约束）：

| 指标 | 计算方式 | 阈值 | 数据源 |
|------|---------|------|-------|
| 安全性 | 1 - (安全事件数 / 总操作数) | $\geq T_{\text{safety}}$ (默认 0.95) | SwimLane `obstacle`/`low_battery` 事件 |
| 资源效率 | 1 - (实际电量消耗 / 预估消耗) | $\geq 0$ (不超预算) | `battery` 首末差值 |

$P^{\text{obj}}_i$ 是回归/GP 模型中的因变量（优化目标），安全性和资源效率是约束 GP 的独立约束函数。

---

## 9. 端到端实验流程

一次完整的边界求解实验，在现有 IDE 中的完整数据流：

```
┌─ 第 1 步：场景准备 ──────────────────────────────────────────────────┐
│                                                                       │
│  UE5 启动场景                                                         │
│    ├── zho/entity/registry → 人类注册 (ENTITY_HUMAN)                  │
│    │     hmta-service: _on_entity_registry()                          │
│    │       → human-profiles.yaml 补全设备配置                          │
│    │       → CapabilityRegistry.register_human_with_devices()          │
│    │       → EffectiveCapabilityResolver → 构建超图设备/通道/能力链     │
│    │       → CommandResolver.register_entity() (legacy sync)          │
│    │                                                                  │
│    ├── zho/entity/registry → 设备注册 (ENTITY_OBJECT + owner)         │
│    │     hmta-service: _on_entity_registry()                          │
│    │       → CapabilityRegistry.update_device_status()                 │
│    │                                                                  │
│    ├── zho/entity/registry → 机器注册 (ENTITY_MACHINE)                │
│    │     hmta-service: _on_entity_registry()                          │
│    │       → CapabilityRegistry.register_entity()                     │
│    │       → 构建超图 entity→has_capability 边                        │
│    │                                                                  │
│    └── zho/entity/{id}/state → 周期性状态上报开始                      │
│          hmta-service: _on_entity_state()                             │
│            → 更新 cognitive_load, fatigue_level, device_status         │
│            → EffectiveCapabilityResolver 实时重算人类有效能力           │
│                                                                       │
│  此时 IDE SwimLane 上半部分显示所有实体卡片:                            │
│    人: [operator-01 (设备: ring, xr, glove)]                          │
│    机: [dog1, dog2]                                                   │
│    物: [建筑物A, ...]                                                 │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─ 第 2 步：实验配置 ──────────────────────────────────────────────────┐
│                                                                       │
│  实验控制器（新增模块）决定本次实验的分配策略：                           │
│                                                                       │
│  Phase A (手动设计):                                                   │
│    实验组配置 = {                                                      │
│      task_type: "patrol",                                             │
│      forced_x: 0.3,           // 强制人类介入度                        │
│      forced_collaboration: "partner",                                 │
│      forced_bt_pattern: "human_approve_execute"                       │
│    }                                                                  │
│                                                                       │
│  Phase B (自动设计):                                                   │
│    GP 采集函数推荐 = {                                                 │
│      suggested_x: 0.55,       // GP 认为此区域不确定性最大              │
│      suggested_task_features: {complexity: 0.6, urgency: 0.4},        │
│      uncertainty: 0.23                                                │
│    }                                                                  │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─ 第 3 步：任务生成（覆写 allocator）─────────────────────────────────┐
│                                                                       │
│  Theia → zho/bt/generate/request                                      │
│    hmta-service: _run_generation()                                    │
│      │                                                                │
│      ├── task_planner_node() → task_plan (正常 LLM 分解)              │
│      │                                                                │
│      ├── allocator_node() → 【实验模式下覆写分配结果】                 │
│      │     正常模式: 按 utility 评分选择最优分配                        │
│      │     实验模式: 强制使用实验配置的 x_i / collaboration             │
│      │     但仍然记录完整 allocation_trace（含所有候选评分）             │
│      │                                                                │
│      ├── bt_builder_node() → BT JSON (根据 bt_pattern 生成)          │
│      ├── validator_node() → 验证                                      │
│      └── fsm_bb_init_node() → FSM + BB                               │
│                                                                       │
│  产物加载到 ExecutionEngine                                            │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─ 第 4 步：任务执行 + 数据采集 ───────────────────────────────────────┐
│                                                                       │
│  Theia → zho/bt/execute/start                                         │
│    ExecutionEngine.start() → Tick Loop (10Hz)                         │
│                                                                       │
│  每 tick 采集:                                                         │
│    ├── SnapshotPublisher → 每个 BT 节点状态                            │
│    ├── ProfilerPublisher → 子任务开始/结束时间                          │
│    └── BlackboardSync → 实时实体状态                                   │
│          ├── 机器: battery, position, state (IDLE/MOVING/WORKING)      │
│          └── 人类: cognitive_load ↑, fatigue_level ↑                   │
│                                                                       │
│  人机交互事件:                                                         │
│    ├── HumanGate 发送 directive → 记录发送时间                         │
│    ├── 操作员在 OperatorDirectiveCard 做出选择                          │
│    │     approve / reject / submit_waypoints                          │
│    ├── ResponseResolver 处理 → 记录响应时间 + 选择                     │
│    └── SwimLane 记录事件 (human_action entry)                          │
│                                                                       │
│  同时在 SwimLane 下半部分实时显示:                                      │
│    12:30:05 │ ● 操作员 已审批执行   │ ● 机器狗1 待命→移动 │            │
│    12:31:22 │                       │ ● 机器狗1 到达点#2 │            │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─ 第 5 步：绩效计算 + 反馈 ───────────────────────────────────────────┐
│                                                                       │
│  任务完成（BT 根节点 SUCCESS/FAILURE）后:                               │
│                                                                       │
│  PerformanceCollector（新增模块）汇总:                                  │
│    ├── 从 allocation_trace 提取 f_i（任务特征）和 x_i（介入度）        │
│    ├── 从 ProfilerPublisher 提取 actual_duration                      │
│    ├── 从 AllocationFeedbackV2 提取 outcome_success                   │
│    ├── 从 SwimLane entries 统计安全事件数                               │
│    ├── 从 Blackboard 提取 battery 首末差值                             │
│    ├── 从 ResponseResolver 日志统计实际响应时间                         │
│    └── 计算综合绩效 P_i                                                │
│                                                                       │
│  输出三元组: (f_i, x_i, P_i)                                          │
│    → 持久化到 experiment_store (JSON / SQLite)                        │
│    → 发布到 zho/allocation/{taskId}/feedback                          │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─ 第 6 步：模型更新 ─────────────────────────────────────────────────┐
│                                                                       │
│  Phase A: 累积 20~30 组后，离线运行岭回归                               │
│    → 输出 α, β, γ → 写入 capability-ontology.yaml utility_weights    │
│                                                                       │
│  Phase B: 每组实验后，更新 GP 模型                                     │
│    → GP 给出下一组实验建议 (suggested_x, suggested_task)               │
│    → 边界曲面可视化（可在 IDE 中新增面板展示）                           │
│                                                                       │
│  Phase C: 每次任务后，Bandit 策略在线更新                               │
│    → 下一次 allocator_node() 直接查询 Bandit 推荐的 x_i               │
│    → 无需手动更新 YAML                                                 │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
```

---

## 10. 需要新增的模块

| 模块 | 位置 | 职责 |
|------|------|------|
| **ExperimentController** | `hmta-service/app/experiment/controller.py` | 管理实验计划：Phase A 的手动实验组配置；Phase B 的 GP 采集函数推荐 |
| **PerformanceCollector** | `hmta-service/app/experiment/collector.py` | 任务完成后汇总 $(f_i, x_i, P_i)$ 三元组，持久化存储 |
| **BoundaryLearner** | `hmta-service/app/experiment/learner.py` | Phase A: 岭回归; Phase B: GP 拟合 + 采集函数; Phase C: Bandit 策略 |
| **ExperimentStore** | `hmta-service/app/experiment/store.py` | 实验数据持久化（SQLite 或 JSON），支持查询历史三元组 |
| **实验模式 Allocator 覆写** | `hmta-service/app/capability/allocator.py` 扩展 | `allocator_node()` 增加实验模式：接受 forced_x 覆写正常评分 |

不需要修改的模块（直接复用）：

- `EffectiveCapabilityResolver` — 设备→通道→能力推导链路不变
- `HyperGraph` — 超图结构不变，边权重由 learner 更新
- `SnapshotPublisher` / `ProfilerPublisher` — 数据采集不变
- `AllocationFeedbackV2` proto — 已定义，只需实现发布逻辑
- SwimLane 事件流 — 同源数据用于安全事件计数
- `ResponseResolver` — 人类响应处理不变，增加响应时间统计

---

## 11. 可解释性设计

### 11.1 核心原则：不解释算法，解释决策

听众不需要理解"高斯过程的核函数"，他们需要理解三件事：

| 层次 | 问题 | 表达方式 |
|------|------|---------|
| **为什么** | 这套系统在解决什么问题？ | 用一个故事讲 |
| **是什么** | 系统给出了什么建议？ | 用一个具体场景讲 |
| **凭什么** | 为什么这个建议是对的？ | 用证据和对比讲 |

### 11.2 概念类比表 — 将数学概念映射到直觉

| 数学概念 | 面向听众的类比 | 一句话解释 |
|---------|--------------|-----------|
| 人类介入度 $x_i$ | 自动驾驶等级 | "就像汽车的 L1~L5 自动驾驶等级——L1 是人全程操控，L5 是完全自动。我们要找到每种任务对应的最佳等级。" |
| 绩效模型 $P(f, x)$ | 体检评分表 | "就像体检会测多个指标（血压、血糖...）然后给一个综合健康分。我们测的是任务完成率、用时、安全性等，综合算出一个绩效分。" |
| 交互项 $\gamma$ | 药物适应症 | "同一种药，对感冒有效但对骨折没用。同理，人类介入对复杂任务有用但对简单任务反而拖慢——交互项就是在找'什么任务吃什么药'。" |
| 能力边界（决策面） | 天气线 | "北方种小麦，南方种水稻，秦岭-淮河一线就是分界线。我们要找的就是任务空间中的'秦岭线'——线的一边该让机器自主，另一边该让人参与。" |
| 高斯过程 (GP) | 天气预报的信心 | "气象站附近的天气预报很准，离气象站远的地方不确定。GP 就是这样——做过实验的区域我们有信心，没试过的区域我们标出'不确定'。" |
| 贝叶斯优化 | 品酒师选酒 | "品酒师不会让你把 100 瓶酒全尝一遍，而是根据你前面几瓶的反馈，聪明地挑下一瓶让你试。贝叶斯优化就是'聪明的实验设计师'。" |
| 注意力预算 | 精力值（游戏） | "操作员的注意力像游戏里的 MP 值——每次审批或规划路径都消耗 MP。超了就会判断失误。系统要确保不把 MP 花光。" |
| 设备→通道→能力链 | 工具箱 | "戴了 XR 眼镜你能看 3D 地图，戴了力反馈手套你能遥控机器人。设备决定你'能做什么'，就像工匠的工具箱决定他能接什么活。" |
| 约束优化 vs 加权优化 | 体检红线 | "血糖超标就是不行，不能说'我跑步成绩好所以血糖高没关系'。安全是红线不是加分项——必须先过红线，再在合格者中选最优。" |
| 认知切换开销 $\delta$ | 换频道 | "你正在看英文电影，突然要你切到中文辩论——前 30 秒你会懵。操作员从巡逻切到排爆也一样，切换瞬间判断力大幅下降。" |
| 分段线性 / 分类核 | 换挡 vs 无级变速 | "人机协作模式像手动挡，只有 1~5 挡。我们不假装有无级变速，而是老老实实给每个挡位分别建模。" |
| 专家先验 | 老师傅的直觉 | "新学徒进厂，在没做过的工序上先按老师傅的经验干；做了几次之后，根据自己的实际成绩调整手法。系统也是先用专家配的权重，积累数据后再自动微调。" |

### 11.3 具体场景走查 — 用一个完整例子讲通全流程

> 以下场景可直接用于汇报演示，所有数字来自现有系统的真实数据结构。

#### 场景：3 只机器狗 + 1 名操作员执行建筑搜索任务

**第一幕：现状（固定权重时代）**

```
任务：搜索 A 区建筑（复杂度高、有未知威胁）
现有分配器的判断：
  机器狗1 → 自主巡逻（robot_utility=0.72）     ← 固定公式算出来的
  机器狗2 → 自主侦察（robot_utility=0.68）
  机器狗3 → 自主排查（robot_utility=0.65）
  操作员  → 不参与（human_utility=0.55 < robot）← 但真的不需要人吗？

实际结果：
  机器狗1 进入建筑后遇到未标记障碍物 → 卡住
  机器狗2 侦察路线不合理 → 遗漏了关键房间
  机器狗3 完成排查 → 但用了 2 倍预期时间
  绩效评分：P = 0.41（差）
```

**问题一目了然**：固定权重不知道"建筑搜索这种复杂任务，人参与能大幅提升绩效"。

**第二幕：实验（边界求解过程）**

```
同样的任务，我们做 3 组对比实验：

实验 A（x=0，纯自主）：
  3 只机器狗全自动 → 绩效 P=0.41

实验 B（x=0.3，人审批）：
  操作员审批路线后机器执行 → 绩效 P=0.62
  ↑ 人只花了 30 秒审批，绩效提升了 50%

实验 C（x=0.7，人规划路径）：
  操作员在 Minimap 上画路线，机器跟随 → 绩效 P=0.85
  ↑ 人花了 3 分钟规划，但绩效几乎翻倍

同时，对简单巡逻任务做同样的实验：

实验 D（x=0，纯自主）：P=0.88
实验 E（x=0.3，人审批）：P=0.82   ← 反而更差！人审批引入了等待延迟
实验 F（x=0.7，人规划）：P=0.71   ← 更差！人规划的路线不如算法优化
```

**结论可以直观地讲**：
- 复杂任务（建筑搜索）：人越参与越好 → 在边界的"人类侧"
- 简单任务（开阔地巡逻）：人越参与越差 → 在边界的"机器侧"
- 边界在哪？系统自动学出来

**第三幕：结果（学到的边界）**

```
           人类介入有帮助 ↑
                         │
   建筑搜索 ●            │    排爆 ●
                         │
   ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ← 能力边界线
                         │
          侦察 ●         │
                         │
   开阔巡逻 ●            │    简单运输 ●
                         │
   人类介入有害 ↓         └──────────────→ 任务复杂度
                        低              高
```

对决策者的表达：
> "系统经过 50 次实验后发现：当任务复杂度超过 0.6 且环境不确定性高时，应该让操作员参与路径规划（partner 模式）。低于这个阈值的任务，机器自主效率更高。这条线就是'能力边界'。"

### 11.4 可视化面板设计（IDE 集成）

建议在 IDE 中新增一个 **Boundary Dashboard** 面板，将抽象模型转化为可操作的视觉信息：

#### 面板 A：边界热力图

```
┌─────────────────────────────────────────────────┐
│  能力边界热力图                    [实验次数: 47] │
│                                                  │
│  任 1.0│ ■■■■■■■■■□□□□□□□□                      │
│  务    │ ■■■■■■■■■■□□□□□□                       │
│  复 0.7│ ■■■■■■■■■■■■□□□□    ■ = 人参与更优      │
│  杂    │ ■■■■■■■■■■■■■□□    □ = 机器自主更优     │
│  度 0.4│ ▒▒▒▒■■■■■■■■■■■    ▒ = 不确定区域       │
│        │ □□□▒▒▒■■■■■■■■■                        │
│     0.1│ □□□□□□▒▒▒■■■■■■                        │
│        └────────────────────                     │
│         0   0.2  0.4  0.6  0.8  1.0              │
│              紧迫度 →                             │
│                                                  │
│  当前任务 ● (复杂度=0.7, 紧迫度=0.5)             │
│  建议: partner 模式 (人规划路径, 信心度 87%)       │
└─────────────────────────────────────────────────┘
```

"不确定区域"（▒）直观告诉操作者："这里我们还不够了解，需要更多实验"。

#### 面板 B：分配决策卡片（替代裸分数）

当前 allocator 输出的是一堆分数（`robot_utility=0.72`），听众无法理解。改为自然语言卡片：

```
┌─────────────────────────────────────────────────┐
│  子任务: 搜索 A 区 2 号楼                         │
│                                                  │
│  推荐方案: 🤝 人机协作 (partner)                  │
│  ┌──────────────────────────────────────────┐    │
│  │ 机器狗1 执行搜索    操作员张三 规划路线    │    │
│  │ (自主导航能力 95%)   (路径规划经验 85%)    │    │
│  └──────────────────────────────────────────┘    │
│                                                  │
│  为什么选这个方案？                                │
│  ├─ 该任务复杂度高 (0.8)，历史数据显示              │
│  │  人参与后绩效从 0.41 提升到 0.85                │
│  ├─ 操作员当前认知负荷低 (0.3)，有余力              │
│  ├─ XR 眼镜 + 手套在线，支持路径规划通道            │
│  └─ 注意力预算剩余 65%，足够承担                   │
│                                                  │
│  备选方案:                                        │
│  ├─ 纯自主 → 预期绩效 0.41 (历史同类任务均值)      │
│  └─ 人审批 → 预期绩效 0.62 (但不如完整协作)        │
│                                                  │
│  [采纳]  [查看详情]  [覆写为其他方案]               │
└─────────────────────────────────────────────────┘
```

关键设计：
- **不显示分数**，显示"为什么"
- **用历史对比**说服："同类任务中，人参与后绩效从 0.41 提升到 0.85"
- **显示备选方案**的预期结果，让用户自己判断
- **列出前提条件**（认知负荷低、设备在线、预算够），用户能验证

#### 面板 C：实验进度看板

```
┌─────────────────────────────────────────────────┐
│  边界求解进度                     Phase B 进行中  │
│                                                  │
│  已完成实验: 47 / ~80                            │
│  ██████████████████████░░░░░░░░  59%             │
│                                                  │
│  模型信心度:                                      │
│  ├─ 简单巡逻区域:  94% ✓  (已收敛)               │
│  ├─ 建筑搜索区域:  87% ✓  (基本收敛)             │
│  ├─ 侦察任务区域:  61% ▒  (需要更多实验)          │
│  └─ 排爆任务区域:  23% ✗  (数据严重不足)          │
│                                                  │
│  下一次推荐实验:                                   │
│  "用 partner 模式执行一次中等复杂度的侦察任务"      │
│  (该区域不确定性最高，一次实验可提升信心度约 8%)     │
│                                                  │
│  [执行推荐实验]  [自定义实验]                      │
└─────────────────────────────────────────────────┘
```

### 11.5 汇报话术模板

#### 面向决策层（3 分钟版）

> "我们发现一个问题：当前系统给机器人分配任务时，用的是固定公式——不管任务多复杂，都倾向于让机器自己干。但实际数据表明，复杂任务中让操作员参与规划，绩效能翻倍。
>
> 我们的方案是：通过反复做对比实验，让系统自己学出'什么任务该让人参与、什么任务该让机器自主'的边界。就像自动驾驶在高速公路上可以自动，但在施工区要交给人——我们要找到每种任务的'施工区线'。
>
> 目前已经做了 47 次实验，在巡逻和建筑搜索这两类任务上，边界已经基本清晰。预计再做 30 次实验，就能覆盖所有主要任务类型。"

#### 面向技术团队（1 分钟版）

> "把 allocator 的固定 utility_weights 替换为数据驱动的学习权重。Phase A 用岭回归冷启动，Phase B 用 GP + BO 精细求解非线性边界。输入是 allocation_trace 中的 (task_features, collaboration_mode, performance)，输出是 utility_weights 的更新值和分配建议。不改架构，新增 4 个模块：ExperimentController, PerformanceCollector, BoundaryLearner, ExperimentStore。"

### 11.6 每个数学步骤对应的"人话"翻译

为文档中的每个关键公式提供对照翻译，方便作者在不同场合切换表达：

| 公式 / 概念 | 人话翻译 |
|------------|---------|
| $P_i = \alpha^\top f_i + \beta x_i + \gamma^\top(x_i \cdot f_i)$ | "绩效 = 任务本身的难度 + 人参与的基础影响 + 人参与对不同类型任务的差异化影响" |
| $\gamma_{\text{complexity}} > 0$ | "复杂任务中，人参与越多效果越好" |
| $\frac{\partial P}{\partial x} = 0$ 求边界 | "找到'再多加一点人力，效果不再提升'的临界点" |
| $\text{Safety} \geq T$ 硬约束 | "安全底线不可商量——不是'效率高就可以冒险'，而是'先保证安全，再谈效率'" |
| $\text{EI} \times \Pr[\text{Safe}]$ 约束采集 | "下一次实验不仅要有信息量，还要保证不会出危险" |
| 认知切换 $\delta_i$ | "操作员刚从巡逻任务切过来，头 30 秒别给他高难度判断" |
| 分段线性 | "自动挡的 5 个档位各有各的油耗曲线，不能混在一起算" |
| $k_{\text{Cat}}(m, m')$ 分类核 | "系统自动学出'人审批'和'人规划路径'到底差多少——不是我们拍脑袋定的" |
| 专家均值先验 $m_{\text{expert}}$ | "没做过实验的任务类型，先按老师傅的配方干；做了几次后用实际数据自动修正" |
| GP 均值 + 方差 | "系统的预测 + 系统对自己预测的信心程度" |
| 采集函数 (Acquisition) | "下一次实验应该试什么，才能最快搞清楚边界在哪" |
| 注意力预算约束 $\sum a(x_i) \leq B$ | "操作员的精力有限，不能什么都让他管" |
| has_capability 边权重更新 | "机器狗1 的巡逻能力评分从 1.0 降到 0.92，因为实际表现不如预期" |
| 上下文老虎机 | "系统每完成一个任务就变聪明一点，自动调整下次的分配策略" |
