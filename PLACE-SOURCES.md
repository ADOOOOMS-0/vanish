# Vanish General Release 6 map sources

Landmark lookups use a bundled snapshot. The game server does not send player GPS to these data sources.

- **Landmarks** — The Vancouver HS map supplied 259 pins across seven layers, including parks, grocery stores, libraries, tennis courts, schools, cafés and fast food. The snapshot preserves their original coordinates. Repeated names are numbered so players can distinguish the pins. [Vancouver HS map](https://www.google.com/maps/d/viewer?mid=1F5zKHcZyjXonYZ5DBsPCEkzHf17G2no)
- **Bus stops** — TransLink GTFS feed `26SEP_20261106` supplies 6,389 bus and trolleybus stops within the regional extract. Tentacles lists the stops within 1 km of the recorded hunter location. Reported stops show their published stop number and exact coordinates. [TransLink GTFS](https://www.translink.ca/about-us/doing-business-with-translink/app-developer-resources/gtfs/gtfs-data)
- **Neighbourhood boundaries** — The City of Vancouver supplies West Point Grey, Kitsilano and Dunbar-Southlands. Statistics Canada supplies the cartographic boundary for the University Endowment Lands. Metro Vancouver supplies the Pacific Spirit Regional Park boundary. Where the park overlaps another region, Matching uses the park. [City of Vancouver](https://opendata.vancouver.ca/explore/assets/local-area-boundary/), [Statistics Canada](https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Cartographic_boundary_files/MapServer/8), [Metro Vancouver](https://services6.arcgis.com/56eqCzQ5SZhBaDST/ArcGIS/rest/services/Regional_Parks_Boundaries/FeatureServer/11)

Coast and major gathering places have no dedicated layer in the supplied map. Coast Measuring prompts are answered manually. A hunter can ask a custom Tentacles prompt and the hiders can reply in their own words. The Starting location Measuring option uses the actual starting point of that round.

Route and arrival data used in this product or service is provided by permission of TransLink. TransLink assumes no responsibility for the accuracy or currency of the Data used in this product or service.

Contains data under the [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/) and [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). Regional Parks boundaries are provided by [Metro Vancouver Open Data](https://open-data-portal-metrovancouver.hub.arcgis.com/).

Bus-line Matching displays representative scheduled shapes from the same TransLink feed, simplified for display. Service detours and uncommon trip variants can differ.
