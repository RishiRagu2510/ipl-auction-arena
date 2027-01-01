-- The teams' colours as the owner gave them on 1 January 2027 (docs/adr/0113; data/input/team_colours.csv).
UPDATE catalog.franchises AS f
   SET primary_colour = c.first, secondary_colour = c.second
  FROM (VALUES
    ('CSK', '#F9CD05', '#0A1172'),
    ('DC', '#17479E', '#ED1C24'),
    ('GT', '#1C2C43', '#DBBE6E'),
    ('KKR', '#3A225D', '#B3A123'),
    ('LSG', '#BE0032', '#00A2E0'),
    ('MI', '#004BA0', '#B49759'),
    ('PBKS', '#DD1F2D', '#B49759'),
    ('RR', '#EA1A85', '#004BA0'),
    ('RCB', '#EC1C24', '#000000'),
    ('SRH', '#FBA81A', '#000000')
  ) AS c (code, first, second)
 WHERE f.short_code = c.code;
