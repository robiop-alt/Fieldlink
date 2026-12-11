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
if __name__=='__main__':unittest.main()
