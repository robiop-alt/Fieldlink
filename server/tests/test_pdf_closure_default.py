import unittest
import re
from unittest.mock import patch
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import planner_pdf

class ClosureDefaults(unittest.TestCase):
 def test_pdf_includes_closure_by_default_and_respects_opt_out(self):
  for setting,expected in [(None,True),(True,True),(False,False)]:
   with self.subTest(setting=setting):
    shot={'name':'Shot','route':[[59.91,10.75],[59.912,10.752]],'waypointCones':[{'altitudeAGL':30},{'altitudeAGL':40}]}
    if setting is not None:shot['pdfClosureArea']=setting
    with patch.object(planner_pdf,'_map'),patch.object(planner_pdf,'_shot_area_context',return_value={'error':'Offline test'}),patch.object(planner_pdf,'_closure_path',wraps=planner_pdf._closure_path) as closure:
     data=planner_pdf.make_planner_pdf({'name':'Test','shots':[shot]})
     self.assertEqual(closure.called,expected)
     self.assertTrue(data.startswith(b'%PDF'))
     self.assertEqual(len(re.findall(rb'/Type /Page\b',data)),1)

class MapLayout(unittest.TestCase):
 def test_close_waypoints_have_separate_numbers_and_heights(self):
  for points in [[(220,110),(228,116),(235,122)],[(220,110)]*3]:
   items=list(planner_pdf._annotations(points,[{'altitudeAGL':v} for v in (7,112,104)],(0,0,510,275),[]))
   self.assertEqual(len(items),3)
   occupied=[]
   for i,(x,y),label,text,width in items:
    self.assertIsNotNone(label)
    for px,py,w,h in [(x,y,14,14),(*label,width,11)]:
     for ax,ay,aw,ah in occupied:
      self.assertTrue(abs(px-ax)>=(aw+w)/2 or abs(py-ay)>=(ah+h)/2)
     occupied.append((px,py,w,h))

 def test_closure_fills_window_with_margin(self):
  points=planner_pdf._closure_bounds([([59.91,10.75],112)])
  z,cx,cy,w,h=planner_pdf._map_window(points,510,275)
  for p in points:
   x,y=planner_pdf._mercator(p,z)
   self.assertLessEqual(abs(x-cx),w*.45)
   self.assertLessEqual(abs(y-cy),h*.41)
   self.assertGreater(abs(y-cy),h*.38)

 def test_marshal_coordinates_are_independent_of_height_labels(self):
  import io
  route=[[59.91136,10.75531],[59.91118,10.76019]]
  positions=[[59.91607,10.75738],[59.91217,10.75953],[59.91255,10.75768],[59.911,10.756]]
  marshals=[dict(position=p) for p in positions]
  canvas=planner_pdf.canvas.Canvas(io.BytesIO())
  for altitude in (5,55,112):
   cones=[dict(altitudeAGL=48),dict(altitudeAGL=altitude)]
   with patch.object(planner_pdf,'_basemap',return_value=None) as tiles,patch.object(planner_pdf,'_draw_marshal') as draw:
    planner_pdf._map(canvas,route,None,cones,marshals,10,230,510,220)
    z,cx,cy,width,height=tiles.call_args.args
    self.assertEqual(draw.call_count,4)
    for i,call in enumerate(draw.call_args_list):
     _,x,y,number=call.args
     px,py=planner_pdf._mercator(positions[i],z)
     self.assertEqual(number,i+1)
     self.assertAlmostEqual(x,265+(px-cx)*510/width)
     self.assertAlmostEqual(y,120-(py-cy)*220/height)
     self.assertTrue(17<=x<=507 and 11<=y<=211)

if __name__=='__main__':unittest.main()
