import urllib.request
from pathlib import Path
import numpy as np
import pandas as pd
import pyarrow.parquet as pq

try:
    import geopandas as gpd
    HAS_GPD = True
except ImportError:
    HAS_GPD = False


VALID_BOROUGHS = {"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"}
DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
LOOKUP_FALLBACK_URL = "https://d37ci6vzurychx.cloudfront.net/misc/taxi_zone_lookup.csv"


def find_project_dir() -> Path:
    """自动定位桌面上包含 .parquet 文件的项目文件夹"""
    script_dir = Path(__file__).resolve().parent
    if list(script_dir.glob("*.parquet")):
        return script_dir

    cwd = Path.cwd()
    if list(cwd.glob("*.parquet")):
        return cwd

    desktop = Path.home() / "Desktop"
    if desktop.exists():
        for folder in desktop.iterdir():
            if folder.is_dir() and list(folder.glob("*.parquet")):
                return folder

    return script_dir


def load_zone_lookup(project_dir: Path, out_dir: Path) -> pd.DataFrame:
    """加载 Taxi Zone Lookup Table，若本地缺失则自动从 NYC TLC 官方源获取"""
    candidates = (
        list(project_dir.glob("*lookup*.csv"))
        + list(project_dir.glob("data/*lookup*.csv"))
        + list(project_dir.glob("*zone*.csv"))
    )
    # 排除自己生成的输出文件
    candidates = [
        p for p in candidates
        if p.name not in {"zone_summary.csv", "zone_day_hour.csv"}
    ]

    if candidates:
        lookup_path = candidates[0]
        print(f"[1/4] 读取区域映射表: {lookup_path.name}")
    else:
        lookup_path = out_dir / "taxi_zone_lookup.csv"
        print(f"[1/4] 本地未找到 taxi_zone_lookup.csv，正在自动下载至: {lookup_path}")
        urllib.request.urlretrieve(LOOKUP_FALLBACK_URL, lookup_path)

    lookup = pd.read_csv(lookup_path)
    lookup.columns = lookup.columns.str.strip()
    lookup["LocationID"] = pd.to_numeric(lookup["LocationID"], errors="coerce")
    lookup = lookup.dropna(subset=["LocationID"]).copy()
    lookup["LocationID"] = lookup["LocationID"].astype(int)
    lookup["Borough"] = lookup["Borough"].astype(str).str.strip()
    lookup["Zone"] = lookup["Zone"].astype(str).str.strip()

    # 仅保留五大行政区的有效区域（排除 264 Unknown, 265 Outside of NYC）
    lookup = lookup[lookup["Borough"].isin(VALID_BOROUGHS)].copy()
    return lookup[["LocationID", "Borough", "Zone"]].drop_duplicates("LocationID")


def export_geojson(project_dir: Path, out_dir: Path, lookup: pd.DataFrame) -> None:
    """将区域边界文件转换为 D3 geoMercator 所需的 EPSG:4326 GeoJSON"""
    geojson_out = out_dir / "nyc_taxi_zones.geojson"
    if not HAS_GPD:
        print("[4/4] 警告: 未安装 geopandas，跳过 GeoJSON 生成（如需地图请运行 pip install geopandas）")
        return

    geo_candidates = (
        list(project_dir.rglob("*.shp"))
        + list(project_dir.rglob("*.geojson"))
        + list(project_dir.rglob("*taxi_zones*.zip"))
    )
    geo_candidates = [p for p in geo_candidates if p.resolve() != geojson_out.resolve()]

    if not geo_candidates:
        print("[4/4] 提示: 未检测到 .shp / .zip / .geojson 边界文件，跳过 GeoJSON 生成")
        return

    src_geo = geo_candidates[0]
    print(f"[4/4] 处理地理边界文件: {src_geo.name} -> {geojson_out.name}")
    gdf = gpd.read_file(src_geo)

    # 统一坐标系为 WGS84 (经纬度)，确保 D3 geoMercator 正常渲染
    if gdf.crs is not None and gdf.crs.to_epsg() != 4326:
        gdf = gdf.to_crs(epsg=4326)

    # 兼容不同字段命名，确保保留 LocationID / zone_id / borough / zone_name
    id_col = next((c for c in gdf.columns if c.lower() in {"locationid", "zone_id"}), None)
    if id_col is None:
        raise ValueError(f"地理边界文件中未找到 LocationID 字段，当前字段: {list(gdf.columns)}")

    gdf["zone_id"] = pd.to_numeric(gdf[id_col], errors="coerce").astype("Int64")
    gdf = gdf.dropna(subset=["zone_id"]).copy()
    gdf["zone_id"] = gdf["zone_id"].astype(int)

    # 合并标准行政区与区域名称
    gdf = gdf.merge(
        lookup.rename(columns={"LocationID": "zone_id", "Borough": "borough", "Zone": "zone_name"}),
        on="zone_id",
        how="inner",
    )

    # 适度简化多边形边界以加快 GitHub Pages 加载速度
    gdf["geometry"] = gdf["geometry"].simplify(tolerance=0.0004, preserve_topology=True)
    gdf = gdf[["zone_id", "zone_name", "borough", "geometry"]]
    gdf.to_file(geojson_out, driver="GeoJSON")
    print(f"      已导出 GeoJSON（共 {len(gdf)} 个区域多边形）")


def process_trips(project_dir: Path, out_dir: Path, lookup: pd.DataFrame) -> None:
    """读取 Parquet 数据，执行清洗并生成 zone_day_hour.csv 与 zone_summary.csv"""
    parquet_files = sorted(project_dir.glob("*.parquet"))
    if not parquet_files:
        raise FileNotFoundError(f"在目录 {project_dir} 下未找到任何 .parquet 文件！")

    # 优先选择 2026-09 文件
    target_pq = next((p for p in parquet_files if "2026-09" in p.name), parquet_files[0])
    print(f"[2/4] 读取行程数据: {target_pq.name}")

    schema_names = pq.read_schema(target_pq).names
    col_map = {c.lower(): c for c in schema_names}

    required_lower = [
        "tpep_pickup_datetime",
        "tpep_dropoff_datetime",
        "pulocationid",
        "dolocationid",
        "payment_type",
        "fare_amount",
        "tip_amount",
    ]
    use_cols = [col_map[c] for c in required_lower if c in col_map]
    df = pd.read_parquet(target_pq, columns=use_cols)
    df.columns = [c.lower() for c in df.columns]

    raw_count = len(df)
    print(f"      原始记录数: {raw_count:,}")

    # 1. 剔除缺失值
    df = df.dropna(subset=[
        "tpep_pickup_datetime",
        "tpep_dropoff_datetime",
        "pulocationid",
        "fare_amount",
        "tip_amount",
    ]).copy()

    df["tpep_pickup_datetime"] = pd.to_datetime(df["tpep_pickup_datetime"], errors="coerce")
    df["tpep_dropoff_datetime"] = pd.to_datetime(df["tpep_dropoff_datetime"], errors="coerce")
    df = df.dropna(subset=["tpep_pickup_datetime", "tpep_dropoff_datetime"])

    # 2. 时间范围过滤：保留 2026 年 9 月全月（若测试其他月份文件则自动匹配主月份）
    sept_mask = (df["tpep_pickup_datetime"] >= "2026-09-01") & (
        df["tpep_pickup_datetime"] < "2026-10-01"
    )
    if sept_mask.sum() > 0:
        df = df[sept_mask]
    else:
        dominant_period = df["tpep_pickup_datetime"].dt.to_period("M").mode()[0]
        print(f"      提示: 数据中无 2026-09 记录，自动保留主月份 {dominant_period}")
        df = df[df["tpep_pickup_datetime"].dt.to_period("M") == dominant_period]

    # 3. 行程逻辑、有效区域及正车费过滤
    valid_zone_ids = set(lookup["LocationID"])
    df["pulocationid"] = df["pulocationid"].astype(int)

    valid_mask = (
        (df["tpep_dropoff_datetime"] > df["tpep_pickup_datetime"])
        & (df["pulocationid"].isin(valid_zone_ids))
        & (df["fare_amount"] > 0)
        & (df["fare_amount"] <= 1000)
        & (df["tip_amount"] >= 0)
        & (df["tip_amount"] <= 500)
    )
    if "dolocationid" in df.columns:
        valid_mask &= df["dolocationid"].notna()

    df = df[valid_mask].copy()
    print(f"      清洗后有效记录数: {len(df):,} (剔除 {raw_count - len(df):,} 条异常记录)")

    # 4. 提取时间维度与计算字段
    df["day_of_week"] = df["tpep_pickup_datetime"].dt.dayofweek  # 0=Mon ... 6=Sun
    df["hour"] = df["tpep_pickup_datetime"].dt.hour              # 0 ... 23
    df["passenger_payment"] = df["fare_amount"] + df["tip_amount"]

    is_cc = df["payment_type"] == 1
    df["cc_fare"] = np.where(is_cc, df["fare_amount"], 0.0)
    df["cc_tip"] = np.where(is_cc, df["tip_amount"], 0.0)
    df["cc_trips"] = is_cc.astype(int)

    # 统计当月每个星期几实际出现的天数（2026年9月: 周二/周三各5天，其余各4天）
    unique_dates = pd.DataFrame({"date": df["tpep_pickup_datetime"].dt.date.unique()})
    unique_dates["day_of_week"] = pd.to_datetime(unique_dates["date"]).dt.dayofweek
    day_counts_map = unique_dates.groupby("day_of_week")["date"].count().to_dict()
    print(f"      各星期实际天数统计 (0=Mon..6=Sun): {day_counts_map}")

    # 5. 构建完整的 (zone_id × day_of_week × hour) 网格，保证热力图 7×24 无缺失格子
    print("[3/4] 聚合生成 zone_day_hour.csv 与 zone_summary.csv ...")
    agg_dh = (
        df.groupby(["pulocationid", "day_of_week", "hour"], as_index=False)
        .agg(
            total_pickups=("passenger_payment", "count"),
            total_payment=("passenger_payment", "sum"),
            cc_fare_amount=("cc_fare", "sum"),
            cc_tip_amount=("cc_tip", "sum"),
            cc_trips=("cc_trips", "sum"),
        )
        .rename(columns={"pulocationid": "zone_id"})
    )

    grid = pd.MultiIndex.from_product(
        [sorted(valid_zone_ids), range(7), range(24)],
        names=["zone_id", "day_of_week", "hour"],
    ).to_frame(index=False)

    zone_day_hour = grid.merge(agg_dh, on=["zone_id", "day_of_week", "hour"], how="left")
    fill_zero_cols = ["total_pickups", "total_payment", "cc_fare_amount", "cc_tip_amount", "cc_trips"]
    zone_day_hour[fill_zero_cols] = zone_day_hour[fill_zero_cols].fillna(0)
    zone_day_hour["total_pickups"] = zone_day_hour["total_pickups"].astype(int)
    zone_day_hour["cc_trips"] = zone_day_hour["cc_trips"].astype(int)

    zone_day_hour["day_count"] = zone_day_hour["day_of_week"].map(day_counts_map).fillna(4).astype(int)
    zone_day_hour["day_name"] = zone_day_hour["day_of_week"].map(lambda d: DAY_NAMES[d])

    # 计算三大核心指标
    zone_day_hour["avg_pickups"] = (zone_day_hour["total_pickups"] / zone_day_hour["day_count"]).round(4)
    zone_day_hour["avg_earnings"] = np.where(
        zone_day_hour["total_pickups"] > 0,
        zone_day_hour["total_payment"] / zone_day_hour["total_pickups"],
        0.0,
    ).round(4)
    zone_day_hour["weighted_tip_pct"] = np.where(
        zone_day_hour["cc_fare_amount"] > 0,
        (zone_day_hour["cc_tip_amount"] / zone_day_hour["cc_fare_amount"]) * 100.0,
        0.0,
    ).round(4)

    # 合并区域名称与行政区
    zone_day_hour = zone_day_hour.merge(
        lookup.rename(columns={"LocationID": "zone_id", "Borough": "borough", "Zone": "zone_name"}),
        on="zone_id",
        how="left",
    )

    ordered_cols = [
        "zone_id",
        "zone_name",
        "borough",
        "day_of_week",
        "day_name",
        "hour",
        "avg_pickups",
        "avg_earnings",
        "weighted_tip_pct",
        "total_pickups",
        "total_payment",
        "cc_fare_amount",
        "cc_tip_amount",
    ]
    zone_day_hour = zone_day_hour[ordered_cols]
    dh_out = out_dir / "zone_day_hour.csv"
    zone_day_hour.to_csv(dh_out, index=False)
    print(f"      已导出: {dh_out} ({len(zone_day_hour):,} 行)")

    # 6. 生成区域级周汇总表 zone_summary.csv
    zone_agg = (
        df.groupby("pulocationid", as_index=False)
        .agg(
            total_trips=("passenger_payment", "count"),
            total_payment=("passenger_payment", "sum"),
            cc_fare_amount=("cc_fare", "sum"),
            cc_tip_amount=("cc_tip", "sum"),
        )
        .rename(columns={"pulocationid": "zone_id"})
    )

    # 从 168 小时周网格计算每个区域的周平均每小时接单量 & 周总接单量
    weekly_pickup_stats = (
        zone_day_hour.groupby("zone_id", as_index=False)
        .agg(
            avg_pickups=("avg_pickups", "mean"),
            weekly_pickups=("avg_pickups", "sum"),
        )
    )

    zone_summary = (
        lookup.rename(columns={"LocationID": "zone_id", "Borough": "borough", "Zone": "zone_name"})
        .merge(weekly_pickup_stats, on="zone_id", how="left")
        .merge(zone_agg, on="zone_id", how="left")
    )
    zone_summary[["total_trips", "total_payment", "cc_fare_amount", "cc_tip_amount"]] = (
        zone_summary[["total_trips", "total_payment", "cc_fare_amount", "cc_tip_amount"]].fillna(0)
    )
    zone_summary["total_trips"] = zone_summary["total_trips"].astype(int)
    zone_summary["avg_pickups"] = zone_summary["avg_pickups"].round(4)
    zone_summary["weekly_pickups"] = zone_summary["weekly_pickups"].round(2)
    zone_summary["avg_earnings"] = np.where(
        zone_summary["total_trips"] > 0,
        zone_summary["total_payment"] / zone_summary["total_trips"],
        0.0,
    ).round(4)
    zone_summary["weighted_tip_pct"] = np.where(
        zone_summary["cc_fare_amount"] > 0,
        (zone_summary["cc_tip_amount"] / zone_summary["cc_fare_amount"]) * 100.0,
        0.0,
    ).round(4)

    summary_cols = [
        "zone_id",
        "zone_name",
        "borough",
        "avg_pickups",
        "weekly_pickups",
        "avg_earnings",
        "weighted_tip_pct",
        "total_trips",
    ]
    summary_out = out_dir / "zone_summary.csv"
    zone_summary[summary_cols].to_csv(summary_out, index=False)
    print(f"      已导出: {summary_out} ({len(zone_summary):,} 行)")


def main() -> None:
    project_dir = find_project_dir()
    out_dir = project_dir / "data"
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f"=== 项目工作目录: {project_dir} ===")

    lookup = load_zone_lookup(project_dir, out_dir)
    process_trips(project_dir, out_dir, lookup)
    export_geojson(project_dir, out_dir, lookup)
    print("=== 数据预处理全部完成！ ===")


if __name__ == "__main__":
    main()