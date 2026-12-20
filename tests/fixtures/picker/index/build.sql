COPY (SELECT * FROM (VALUES
 ('FXP:KEYS','Keys Reef Area','FXP','protected_area','MultiPolygon','fx_picker',{'xmin':-83::DOUBLE,'ymin':24::DOUBLE,'xmax':-80::DOUBLE,'ymax':26::DOUBLE},-81.5::DOUBLE,25.0::DOUBLE,66467::DOUBLE),
 ('FXP:GULF','Gulf Banks Area','FXP','protected_area','MultiPolygon','fx_picker',{'xmin':-94::DOUBLE,'ymin':27::DOUBLE,'xmax':-92::DOUBLE,'ymax':29::DOUBLE},-93.0::DOUBLE,28.0::DOUBLE,44311::DOUBLE),
 ('FXP:CHAN','Channel Shelf Area','FXP','protected_area','MultiPolygon','fx_picker',{'xmin':-121::DOUBLE,'ymin':33::DOUBLE,'xmax':-119::DOUBLE,'ymax':35::DOUBLE},-120.0::DOUBLE,34.0::DOUBLE,44311::DOUBLE),
 ('FXP:BAY','Bay Canyon Area','FXP','protected_area','MultiPolygon','fx_picker',{'xmin':-123.5::DOUBLE,'ymin':36::DOUBLE,'xmax':-121.5::DOUBLE,'ymax':38::DOUBLE},-122.5::DOUBLE,37.0::DOUBLE,44311::DOUBLE),
 ('FXP:ISLE','Isle Shoal Area','FXP','protected_area','MultiPolygon','fx_picker',{'xmin':-158::DOUBLE,'ymin':20::DOUBLE,'xmax':-155::DOUBLE,'ymax':22::DOUBLE},-156.5::DOUBLE,21.0::DOUBLE,66467::DOUBLE),
 ('FXO:ONE','First Lease Block','FXO','lease','MultiPolygon','fx_other',{'xmin':-75::DOUBLE,'ymin':36::DOUBLE,'xmax':-73::DOUBLE,'ymax':38::DOUBLE},-74.0::DOUBLE,37.0::DOUBLE,44311::DOUBLE),
 ('FXO:TWO','Second Lease Block','FXO','lease','MultiPolygon','fx_other',{'xmin':-72::DOUBLE,'ymin':39::DOUBLE,'xmax':-70::DOUBLE,'ymax':41::DOUBLE},-71.0::DOUBLE,40.0::DOUBLE,44311::DOUBLE)
) t(place_id,name,authority,place_type,geom_type,collection,bbox,centroid_lon,centroid_lat,area_km2)) TO 'index/places_index.parquet' (FORMAT PARQUET, COMPRESSION ZSTD);
